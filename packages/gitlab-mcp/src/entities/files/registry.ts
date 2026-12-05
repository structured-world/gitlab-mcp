import * as z from 'zod';
import { types } from 'node:util';
import { BrowseFilesSchema } from './schema-readonly';
import { ManageFilesSchema } from './schema';
import { gitlab, toQuery } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { encodeApiSegment } from '../../utils/api-path';
import { enhancedFetch } from '../../utils/fetch';
import { getGitLabBaseUrl } from '../../utils/gitlab-base-url';
import { ToolRegistry, EnhancedToolDefinition } from '../../types';
import { assertActionAllowed } from '../utils';
import { commitFileBatch, fileExists } from './batch-handler';
import { editRepositoryFile } from './edit-handler';
import { patchRepositoryFiles } from './patch-handler';
import { readRepositoryFile } from './read';
import { NotTextError, selectLines } from './line-range';

/**
 * Files tools registry - 2 CQRS tools replacing 5 individual tools
 *
 * browse_files (Query): tree listing + file content reading
 * manage_files (Command): single file, batch commit, markdown upload
 */
export const filesToolRegistry: ToolRegistry = new Map<string, EnhancedToolDefinition>([
  // ============================================================================
  // browse_files - CQRS Query Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'browse_files',
    {
      name: 'browse_files',
      projectableActions: ['tree'],
      description:
        'Explore project file structure and read source code. Actions: tree (list directory contents with recursive depth control), content (read file at specific ref/branch; UTF-8 text or base64 for binary data, with encoding, byte size and the last_commit_id an edit can pass back; start_line/end_line read only a line range of a text file), download_attachment (get uploaded file by secret+filename). Related: manage_files to create/update files.',
      inputSchema: z.toJSONSchema(BrowseFilesSchema),
      // Downloading an upload by secret + filename landed in GitLab 17.4.
      requirements: {
        default: { tier: 'free' },
        actions: { download_attachment: { tier: 'free', minVersion: '17.4' } },
      },
      gate: { envVar: 'USE_FILES', defaultValue: true },
      handler: async (args: unknown) => {
        const input = BrowseFilesSchema.parse(args);

        assertActionAllowed('browse_files', input.action);

        switch (input.action) {
          case 'tree': {
            // TypeScript knows: input has path, recursive, per_page, page (optional)
            const query: Record<string, string | number | boolean | undefined> = {};
            if (input.path) query.path = input.path;
            if (input.ref) query.ref = input.ref;
            if (input.recursive !== undefined) query.recursive = input.recursive;
            if (input.per_page !== undefined) query.per_page = input.per_page;
            if (input.page !== undefined) query.page = input.page;

            return gitlab.get(`projects/${normalizeProjectId(input.project_id)}/repository/tree`, {
              query: toQuery(query, []),
            });
          }

          case 'content': {
            // The raw read carries the file's version in its headers, so the read can be
            // tied to a later edit or update at no extra request.
            const file = await readRepositoryFile(input.project_id, input.file_path, input.ref);
            const bytes = file.bytes;
            const version = {
              last_commit_id: file.last_commit_id,
              blob_id: file.blob_id,
              content_sha256: file.content_sha256,
            };
            if (input.start_line !== undefined || input.end_line !== undefined) {
              let selection;
              try {
                selection = selectLines(bytes, input.start_line ?? 1, input.end_line);
              } catch (error) {
                if (error instanceof NotTextError)
                  throw new Error(`browse_files content: ${error.message}`, { cause: error });
                throw error;
              }
              return {
                file_path: input.file_path,
                ref: input.ref ?? 'HEAD',
                size: bytes.byteLength,
                encoding: 'utf8',
                content_type: file.content_type,
                ...selection,
                ...version,
              };
            }
            let content: string;
            let encoding: 'utf8' | 'base64';
            try {
              // Encoding Standard, TextDecoder.decode: fatal mode rejects malformed UTF-8.
              // https://encoding.spec.whatwg.org/#dom-textdecoder-decode
              content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
              encoding = 'utf8';
            } catch (error) {
              if (
                !types.isNativeError(error) ||
                !('code' in error) ||
                error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA'
              ) {
                throw error;
              }
              content = bytes.toString('base64');
              encoding = 'base64';
            }
            return {
              file_path: input.file_path,
              ref: input.ref ?? 'HEAD',
              size: bytes.byteLength,
              content,
              encoding,
              content_type: file.content_type,
              ...version,
            };
          }

          case 'download_attachment': {
            // TypeScript knows: input has project_id, secret, filename (required)
            const apiUrl = `${getGitLabBaseUrl()}/api/v4/projects/${normalizeProjectId(input.project_id)}/uploads/${encodeApiSegment(input.secret)}/${encodeApiSegment(input.filename)}`;
            const response = await enhancedFetch(apiUrl);

            if (!response.ok) {
              throw new Error(`GitLab API error: ${response.status} ${response.statusText}`);
            }

            const attachment = await response.arrayBuffer();
            return {
              filename: input.filename,
              content: Buffer.from(attachment).toString('base64'),
              contentType: response.headers.get('content-type') ?? 'application/octet-stream',
            };
          }

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],

  // ============================================================================
  // manage_files - CQRS Command Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'manage_files',
    {
      name: 'manage_files',
      description:
        'Create, update, or upload repository files. Actions: single (create/update one file with commit message), batch (atomic multi-file commit of full contents; a new branch can start from a commit or the fork parent), edit (change exact fragments of an existing text file without resending it; dry_run previews the diff, a file changed since it was read is refused), patch (exact-fragment edits of several existing text files in one commit; nothing is written unless every edit applies), upload (add attachment returning markdown link). Related: browse_files to read existing files.',
      inputSchema: z.toJSONSchema(ManageFilesSchema),
      requirements: { default: { tier: 'free' } },
      gate: { envVar: 'USE_FILES', defaultValue: true },
      handler: async (args: unknown) => {
        const input = ManageFilesSchema.parse(args);

        assertActionAllowed('manage_files', input.action);

        switch (input.action) {
          case 'single': {
            // TypeScript knows: input has file_path, content, commit_message, branch (required)
            const { project_id, file_path, action: _action, overwrite, ...body } = input;
            const normalizedProjectId = normalizeProjectId(project_id);
            const encodedFilePath = encodeURIComponent(file_path);

            // If overwrite=true, check file existence and use appropriate HTTP method
            if (overwrite) {
              const exists = await fileExists(
                project_id,
                file_path,
                body.start_branch ?? body.branch,
              );
              // Use PUT for update, POST for create
              const method = exists ? 'put' : 'post';
              return gitlab[method](
                `projects/${normalizedProjectId}/repository/files/${encodedFilePath}`,
                {
                  body,
                  contentType: 'form',
                },
              );
            }

            // Default behavior (overwrite=false or omitted): always POST (create only)
            return gitlab.post(
              `projects/${normalizedProjectId}/repository/files/${encodedFilePath}`,
              {
                body,
                contentType: 'form',
              },
            );
          }

          case 'batch':
            return commitFileBatch(input);

          case 'edit':
            return editRepositoryFile(input);

          case 'patch':
            return patchRepositoryFiles(input);

          case 'upload': {
            // TypeScript knows: input has file, filename (required)
            const formData = new FormData();
            const buffer = Buffer.from(input.file, 'base64');
            // Buffer is a Uint8Array subclass, can be passed directly to File constructor
            const fileObj = new File([buffer], input.filename, {
              type: 'application/octet-stream',
            });
            formData.append('file', fileObj);

            return gitlab.post(`projects/${normalizeProjectId(input.project_id)}/uploads`, {
              body: formData,
            });
          }

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],
]);

export function getFilesReadOnlyToolNames(): string[] {
  return ['browse_files'];
}

export function getFilesToolDefinitions(): EnhancedToolDefinition[] {
  return Array.from(filesToolRegistry.values());
}

export function getFilteredFilesTools(readOnlyMode: boolean = false): EnhancedToolDefinition[] {
  if (readOnlyMode) {
    const readOnlyNames = getFilesReadOnlyToolNames();
    return Array.from(filesToolRegistry.values()).filter((tool) =>
      readOnlyNames.includes(tool.name),
    );
  }
  return getFilesToolDefinitions();
}
