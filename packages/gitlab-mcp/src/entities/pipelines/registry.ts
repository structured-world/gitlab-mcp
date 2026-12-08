import * as z from 'zod';
import { BrowsePipelinesSchema } from './schema-readonly';
import { ManagePipelineSchema } from './schema';
import { gitlab, toQuery } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { encodeApiSegment } from '../../utils/api-path';
import { enhancedFetch } from '../../utils/fetch';
import { getGitLabBaseUrl } from '../../utils/gitlab-base-url';
import { logError } from '../../logger';
import { ToolRegistry, EnhancedToolDefinition } from '../../types';
import { assertActionAllowed, assertDefined } from '../utils';
import { createMergeRequestPipeline } from './merge-request-pipeline';
import { readTracePage, TRACE_PAGE_BYTES } from './trace';
import { readArtifactFile } from './artifact';
import { REPORT_TYPE_MIN_VERSION } from './artifact-report';
import { grepArtifactFile } from './artifact-grep';
import { grepStream } from './line-grep-worker';
import { openTrace } from './trace-open';
import { grepPipelineLogs, LOG_GREP_BUDGET_MS, sectionOption } from './pipeline-grep';
import { listLogSections, readSectionLogs } from './job-log-sections';
import { listPipelineSchedules } from './schedules';
import { listPipelineArtifacts } from './artifact-inventory';
import { PIPELINE_RENAME_MIN_VERSION, renamePipeline } from './rename';

/**
 * Pipelines tools registry - 2 CQRS tools replacing 12 individual tools
 *
 * browse_pipelines (Query): list, get, jobs, triggers, artifacts, schedules, job, log_sections, logs, log_grep, artifact_file, artifact_grep
 * manage_pipeline (Command): create, retry, cancel, rename, play_job, retry_job, cancel_job
 */
export const pipelinesToolRegistry: ToolRegistry = new Map<string, EnhancedToolDefinition>([
  // ============================================================================
  // browse_pipelines - CQRS Query Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'browse_pipelines',
    {
      name: 'browse_pipelines',
      projectableActions: ['list', 'jobs', 'triggers', 'schedules'],
      description:
        "Monitor CI/CD pipelines and read job logs or individual artifact files. Actions: list (filter by status/ref/source/username), get (pipeline details), jobs (list pipeline jobs), triggers (bridge/trigger jobs), artifacts (one page of a pipeline's jobs with the artifacts each uploaded: type, file name, format, size, expiry as GitLab reports it, and whether artifact_file reads it by report_type or by a path inside the archive; downstream_targets adds the child and multi-project pipelines its trigger jobs started, one level down, to inventory next), schedules (pipeline schedule definitions: cron, timezone, ref, next run, owner, active; filter active or inactive; input and variable values left out), job (single job details), log_sections (sections of a job log such as step_script, with line ranges and durations), logs (job console output; section reads within one section), log_grep (RE2 search over a whole job log with context, or within one section; with pipeline_id instead of job_id, searches the failed jobs of a pipeline and its child pipelines in one call, grouped per job; preset 'failures' finds errors without a pattern), artifact_file (bounded UTF-8 text with byte continuation; an archive entry by artifact_path, or a report uploaded through artifacts:reports, such as JUnit XML, by report_type), artifact_grep (RE2 search over one such text artifact file, with context, line numbers and byte offsets for artifact_file). Related: manage_pipeline to trigger/retry/cancel pipelines and play/retry/cancel individual jobs.",
      inputSchema: z.toJSONSchema(BrowsePipelinesSchema),
      requirements: {
        default: { tier: 'free' },
        parameters: { report_type: { tier: 'free', minVersion: REPORT_TYPE_MIN_VERSION } },
      },
      gate: { envVar: 'USE_PIPELINE', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = BrowsePipelinesSchema.parse(args);

        assertActionAllowed('browse_pipelines', input.action);

        switch (input.action) {
          case 'list': {
            // TypeScript knows: input has scope, status, source, ref, sha, etc. (optional)
            const { project_id, action: _action, ...queryOptions } = input;
            return gitlab.get(`projects/${normalizeProjectId(project_id)}/pipelines`, {
              query: toQuery(queryOptions, []),
            });
          }

          case 'get': {
            // TypeScript knows: input has pipeline_id (required)
            const { project_id, pipeline_id } = input;
            return gitlab.get(
              `projects/${normalizeProjectId(project_id)}/pipelines/${encodeApiSegment(pipeline_id)}`,
            );
          }

          case 'jobs': {
            // TypeScript knows: input has pipeline_id (required), job_scope, include_retried, etc. (optional)
            const { project_id, pipeline_id, job_scope, include_retried, per_page, page } = input;
            // Map job_scope to scope for GitLab API
            const queryOptions: Record<string, unknown> = {};
            if (job_scope) queryOptions.scope = job_scope;
            if (include_retried !== undefined) queryOptions.include_retried = include_retried;
            if (per_page !== undefined) queryOptions.per_page = per_page;
            if (page !== undefined) queryOptions.page = page;
            return gitlab.get(
              `projects/${normalizeProjectId(project_id)}/pipelines/${encodeApiSegment(pipeline_id)}/jobs`,
              { query: toQuery(queryOptions, []) },
            );
          }

          case 'triggers': {
            // TypeScript knows: input has pipeline_id (required), trigger_scope, include_retried, etc. (optional)
            const { project_id, pipeline_id, trigger_scope, include_retried, per_page, page } =
              input;
            // Map trigger_scope to scope for GitLab API
            const queryOptions: Record<string, unknown> = {};
            if (trigger_scope) queryOptions.scope = trigger_scope;
            if (include_retried !== undefined) queryOptions.include_retried = include_retried;
            if (per_page !== undefined) queryOptions.per_page = per_page;
            if (page !== undefined) queryOptions.page = page;
            return gitlab.get(
              `projects/${normalizeProjectId(project_id)}/pipelines/${encodeApiSegment(pipeline_id)}/bridges`,
              { query: toQuery(queryOptions, []) },
            );
          }

          case 'artifacts':
            return listPipelineArtifacts(input);

          case 'schedules':
            return listPipelineSchedules(input);

          case 'job': {
            // TypeScript knows: input has job_id (required)
            const { project_id, job_id } = input;
            return gitlab.get(
              `projects/${normalizeProjectId(project_id)}/jobs/${encodeApiSegment(job_id)}`,
            );
          }

          case 'artifact_file':
            return readArtifactFile(input);

          case 'artifact_grep':
            return grepArtifactFile(input);

          case 'log_sections':
            return listLogSections(input);

          case 'log_grep': {
            const { project_id, job_id, patterns = [], preset } = input;
            if (job_id === undefined) return grepPipelineLogs(input);
            if (patterns.length === 0 && !preset)
              throw new Error('log_grep needs patterns, a preset or both');
            return grepStream(
              {
                patterns,
                preset,
                before: input.before,
                after: input.after,
                maxMatches: input.max_matches,
                invert: input.invert ?? false,
                startLine: input.start_line ?? 0,
                normalize: !input.raw,
                budgetMs: LOG_GREP_BUDGET_MS,
                // The same text bound as one page of `logs`.
                outputBytes: TRACE_PAGE_BYTES,
                ...sectionOption(input),
              },
              () => openTrace(project_id, job_id),
            );
          }

          case 'logs': {
            // TypeScript knows: input has job_id (required), per_page, start (optional)
            const { project_id, job_id, per_page, start, section } = input;
            if (section !== undefined) return readSectionLogs({ ...input, section });

            const defaultMaxLines = 200;
            const maxLinesToShow = per_page ?? defaultMaxLines;
            const page = await readTracePage(
              await openTrace(project_id, job_id),
              maxLinesToShow,
              start,
            );
            const { lines: processedLines, totalLines, startLine: effectiveStart } = page;
            let outOfBoundsMessage = '';
            if (start !== undefined && start >= 0) {
              if (start >= totalLines) {
                outOfBoundsMessage = `[OUT OF BOUNDS: Start position ${start} exceeds total lines ${totalLines}. Available range: 0-${totalLines - 1}]`;
              } else if (start + maxLinesToShow > totalLines) {
                const availableFromStart = totalLines - start;
                outOfBoundsMessage = `[PARTIAL REQUEST: Requested ${maxLinesToShow} lines from position ${start}, but only ${availableFromStart} lines available]`;
              }
            }

            const actualDataLines = processedLines.length;

            if (outOfBoundsMessage) {
              processedLines.unshift(outOfBoundsMessage);
            }

            // Position-aware truncation message
            if (actualDataLines < totalLines && !outOfBoundsMessage) {
              const endLine = effectiveStart + actualDataLines - 1;
              let truncationMessage: string;
              if (start === undefined || start < 0) {
                // Default or negative start: showing tail of log
                truncationMessage = `[LOG TRUNCATED: Showing last ${actualDataLines} of ${totalLines} lines (lines ${effectiveStart}-${endLine})]`;
              } else {
                // Positive start: showing specific range from beginning/middle
                truncationMessage = `[LOG TRUNCATED: Showing lines ${effectiveStart}-${endLine} of ${totalLines}]`;
              }
              processedLines.unshift(truncationMessage);
            }

            if (page.truncation) {
              processedLines.unshift(
                `[LOG CONTENT TRUNCATED: ${page.truncation.lines.length} source lines are incomplete due to byte limits. See truncation.lines; line pagination cannot recover omitted bytes.]`,
              );
            }

            const hasMore = effectiveStart + actualDataLines < totalLines;
            const nextStart = hasMore ? effectiveStart + actualDataLines : null;

            return {
              trace: processedLines.join('\n'),
              totalLines,
              shownLines: actualDataLines,
              startLine: effectiveStart,
              hasMore,
              nextStart,
              ...(page.truncation ? { truncation: page.truncation } : {}),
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
  // manage_pipeline - CQRS Command Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'manage_pipeline',
    {
      name: 'manage_pipeline',
      description:
        "Trigger, retry, cancel or rename CI/CD pipelines and control individual jobs. Pipeline actions: create (run a pipeline on a branch/tag ref with variables or typed inputs, or a merge request pipeline with merge_request_iid), retry (re-run failed jobs), cancel (stop running pipeline), rename (set a pipeline's name, GitLab 16.6+). Job actions: play_job (trigger a manual/delayed job with variables), retry_job (re-run a single job), cancel_job (stop a running job). Related: browse_pipelines actions 'job'/'logs' for job details.",
      inputSchema: z.toJSONSchema(ManagePipelineSchema),
      requirements: {
        default: { tier: 'free' },
        actions: { rename: { tier: 'free', minVersion: PIPELINE_RENAME_MIN_VERSION } },
        parameters: { inputs: { tier: 'free', minVersion: '17.10' } },
      },
      gate: { envVar: 'USE_PIPELINE', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = ManagePipelineSchema.parse(args);

        assertActionAllowed('manage_pipeline', input.action);

        switch (input.action) {
          case 'create': {
            const { project_id, ref, merge_request_iid, variables, inputs } = input;

            if (merge_request_iid !== undefined) {
              return createMergeRequestPipeline(project_id, merge_request_iid);
            }
            // The schema guarantees ref whenever merge_request_iid is absent.
            assertDefined(ref, 'ref');

            // Custom handling - ref in query, variables/inputs in body with detailed error handling
            const queryParams = new URLSearchParams();
            queryParams.set('ref', ref);

            const body: Record<string, unknown> = {};

            // Legacy variables (array of {key, value, variable_type})
            if (variables && variables.length > 0) {
              body.variables = variables;
            }

            // Typed inputs (object with input_name: value); API parameter since GitLab 17.10
            if (inputs && Object.keys(inputs).length > 0) {
              body.inputs = inputs;
            }

            const apiUrl = `${getGitLabBaseUrl()}/api/v4/projects/${normalizeProjectId(project_id)}/pipeline?${queryParams}`;

            const response = await enhancedFetch(apiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            });

            if (!response.ok) {
              let errorMessage = `GitLab API error: ${response.status} ${response.statusText}`;
              try {
                const errorBody = (await response.json()) as Record<string, unknown>;

                if (errorBody.message) {
                  if (typeof errorBody.message === 'string') {
                    errorMessage += ` - ${errorBody.message}`;
                  } else if (typeof errorBody.message === 'object' && errorBody.message !== null) {
                    const errorDetails: string[] = [];
                    const messageObj = errorBody.message as Record<string, unknown>;

                    Object.keys(messageObj).forEach((key) => {
                      const value = messageObj[key];
                      if (Array.isArray(value)) {
                        errorDetails.push(`${key}: ${value.join(', ')}`);
                      } else {
                        errorDetails.push(`${key}: ${String(value)}`);
                      }
                    });

                    if (errorDetails.length > 0) {
                      errorMessage += ` - ${errorDetails.join('; ')}`;
                    }
                  }
                }
                if (typeof errorBody.error === 'string') {
                  errorMessage += ` - ${errorBody.error}`;
                }
                if (Array.isArray(errorBody.errors)) {
                  errorMessage += ` - ${errorBody.errors.map((e) => String(e)).join(', ')}`;
                }

                logError('manage_pipeline create failed', {
                  status: response.status,
                  errorBody,
                  url: apiUrl,
                });
              } catch {
                logError('manage_pipeline create failed (could not parse error)', {
                  status: response.status,
                  url: apiUrl,
                });
              }
              throw new Error(errorMessage);
            }

            const pipeline = (await response.json()) as Record<string, unknown>;
            return pipeline;
          }

          case 'retry': {
            // TypeScript knows: input has pipeline_id (required)
            const { project_id, pipeline_id } = input;

            return gitlab.post(
              `projects/${normalizeProjectId(project_id)}/pipelines/${encodeApiSegment(pipeline_id)}/retry`,
            );
          }

          case 'cancel': {
            // TypeScript knows: input has pipeline_id (required)
            const { project_id, pipeline_id } = input;

            return gitlab.post(
              `projects/${normalizeProjectId(project_id)}/pipelines/${encodeApiSegment(pipeline_id)}/cancel`,
            );
          }

          case 'rename':
            return renamePipeline(input);

          case 'play_job': {
            // TypeScript knows: input has job_id (required), job_variables_attributes (optional)
            const { project_id, job_id, job_variables_attributes } = input;
            const body: Record<string, unknown> = {};
            if (job_variables_attributes) {
              body.job_variables_attributes = job_variables_attributes;
            }
            return gitlab.post(
              `projects/${normalizeProjectId(project_id)}/jobs/${encodeApiSegment(job_id)}/play`,
              {
                body,
                contentType: 'json',
              },
            );
          }

          case 'retry_job': {
            // TypeScript knows: input has job_id (required)
            const { project_id, job_id } = input;
            return gitlab.post(
              `projects/${normalizeProjectId(project_id)}/jobs/${encodeApiSegment(job_id)}/retry`,
            );
          }

          case 'cancel_job': {
            // TypeScript knows: input has job_id (required), force (optional)
            const { project_id, job_id, force } = input;
            const query = force ? { force: 'true' } : undefined;
            return gitlab.post(
              `projects/${normalizeProjectId(project_id)}/jobs/${encodeApiSegment(job_id)}/cancel`,
              {
                query,
              },
            );
          }

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],
]);

export function getPipelinesReadOnlyToolNames(): string[] {
  return ['browse_pipelines'];
}

export function getPipelinesToolDefinitions(): EnhancedToolDefinition[] {
  return Array.from(pipelinesToolRegistry.values());
}

export function getFilteredPipelinesTools(readOnlyMode: boolean = false): EnhancedToolDefinition[] {
  if (readOnlyMode) {
    const readOnlyNames = getPipelinesReadOnlyToolNames();
    return Array.from(pipelinesToolRegistry.values()).filter((tool) =>
      readOnlyNames.includes(tool.name),
    );
  }
  return getPipelinesToolDefinitions();
}
