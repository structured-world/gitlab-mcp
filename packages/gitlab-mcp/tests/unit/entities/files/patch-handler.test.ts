import { filesToolRegistry } from '../../../../src/entities/files/registry';
import { DIFF_MAX_BYTES, PATCH_MAX_FILES } from '../../../../src/entities/files/edit';
import Ajv2020 from 'ajv/dist/2020';
import { classifyError, parseGitLabApiError } from '../../../../src/utils/error-handler';
import { flattenDiscriminatedUnion } from '../../../../src/utils/schema-utils';
import { installFetchMock, mockEnhancedFetch } from '../../helpers/fetch-mock';

jest.mock('../../../../src/utils/fetch', () => ({ enhancedFetch: jest.fn() }));
installFetchMock();

const API = 'https://gitlab.example.com/api/v4/projects/group%2Fproject';
const NEW_COMMIT = 'cccc3333';
const values = 'replicas: 2\nresources:\n  cpu: 500m\n';
const chart = 'name: app\nversion: 1.0.0\n';

/** The raw file response, with the version headers GitLab sends. */
function rawFile(body: string, commit: string): Response {
  return new Response(body, {
    headers: {
      'content-type': 'text/plain',
      'x-gitlab-last-commit-id': commit,
      'x-gitlab-blob-id': `blob-${commit}`,
    },
  });
}

function json(payload: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Answer each request by its method and URL, as the files of a patch are read in parallel and
 * the order of their requests is not fixed. Unrouted requests fail the test.
 */
function route(routes: Record<string, () => Response>): void {
  mockEnhancedFetch.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(url).replace(API, '')}`;
    const answer = routes[key];
    if (!answer) throw new Error(`unrouted request: ${key}`);
    return Promise.resolve(answer());
  });
}

const VALUES_RAW = 'GET /repository/files/chart%2Fvalues.yaml/raw?ref=main';
const CHART_RAW = 'GET /repository/files/chart%2FChart.yaml/raw?ref=main';
const COMMIT = 'POST /repository/commits';

const patch = (args: Record<string, unknown> = {}) =>
  filesToolRegistry.get('manage_files')!.handler({
    action: 'patch',
    project_id: 'group/project',
    branch: 'main',
    commit_message: 'Release 1.1',
    files: [
      { file_path: 'chart/values.yaml', edits: [{ old_text: 'cpu: 500m', new_text: 'cpu: 750m' }] },
      {
        file_path: 'chart/Chart.yaml',
        edits: [{ old_text: 'version: 1.0.0', new_text: 'version: 1.1.0' }],
      },
    ],
    ...args,
  });

/** Requests sent with the given method and path. */
function sent(key: string): RequestInit[] {
  return mockEnhancedFetch.mock.calls
    .filter(([url, init]) => `${init?.method ?? 'GET'} ${String(url).replace(API, '')}` === key)
    .map(([, init]) => init ?? {});
}

describe('manage_files patch', () => {
  it('previews every file with dry_run and writes nothing', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
    });
    const result = (await patch({ dry_run: true })) as {
      dry_run: boolean;
      files: Array<{ file_path: string; diff: string; last_commit_id: string; blob_id: string }>;
    };
    expect(result.dry_run).toBe(true);
    expect(result.files.map((file) => [file.file_path, file.last_commit_id, file.blob_id])).toEqual(
      [
        ['chart/values.yaml', 'v1', 'blob-v1'],
        ['chart/Chart.yaml', 'c1', 'blob-c1'],
      ],
    );
    expect(result.files[0].diff).toContain('-  cpu: 500m\n+  cpu: 750m');
    expect(result.files[1].diff).toContain('-version: 1.0.0\n+version: 1.1.0');
    expect(sent(COMMIT)).toHaveLength(0);
  });

  it('commits every file in one commit, each conditioned on the version it was read at', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
      [COMMIT]: () => json({ id: NEW_COMMIT }, 201, 'Created'),
    });
    const result = await patch({ author_name: 'Bot', author_email: 'bot@example.com' });
    expect(result).toMatchObject({
      branch: 'main',
      commit_id: NEW_COMMIT,
      files: [
        { file_path: 'chart/values.yaml', replacements: [1], last_commit_id: NEW_COMMIT },
        { file_path: 'chart/Chart.yaml', replacements: [1], last_commit_id: NEW_COMMIT },
      ],
    });
    const commits = sent(COMMIT);
    expect(commits).toHaveLength(1);
    expect(JSON.parse(String(commits[0].body))).toEqual({
      branch: 'main',
      commit_message: 'Release 1.1',
      author_name: 'Bot',
      author_email: 'bot@example.com',
      stats: false,
      actions: [
        {
          action: 'update',
          file_path: 'chart/values.yaml',
          content: 'replicas: 2\nresources:\n  cpu: 750m\n',
          encoding: 'text',
          last_commit_id: 'v1',
        },
        {
          action: 'update',
          file_path: 'chart/Chart.yaml',
          content: 'name: app\nversion: 1.1.0\n',
          encoding: 'text',
          last_commit_id: 'c1',
        },
      ],
    });
  });

  it('refuses the whole patch when one file has an edit that does not apply', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
    });
    await expect(
      patch({
        files: [
          { file_path: 'chart/values.yaml', edits: [{ old_text: 'cpu: 500m', new_text: 'x' }] },
          { file_path: 'chart/Chart.yaml', edits: [{ old_text: 'version: 9', new_text: 'x' }] },
        ],
      }),
    ).rejects.toThrow(
      'manage_files patch: chart/Chart.yaml: edit 0: old_text was not found in the file; nothing was committed',
    );
    expect(sent(COMMIT)).toHaveLength(0);
  });

  it('reports every refused file at once', async () => {
    route({
      [VALUES_RAW]: () => json({ message: '404 File Not Found' }, 404, 'Not Found'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
    });
    // A file that cannot be read does not hide a bad edit of a file that was read.
    await expect(
      patch({
        files: [
          { file_path: 'chart/values.yaml', edits: [{ old_text: 'a', new_text: 'b' }] },
          { file_path: 'chart/Chart.yaml', edits: [{ old_text: 'version: 9', new_text: 'x' }] },
        ],
      }),
    ).rejects.toThrow(
      [
        'manage_files patch: 2 files cannot be patched, nothing was committed:',
        '- manage_files patch: chart/values.yaml: not a file at main; patch changes existing files, create one with action single',
        '- manage_files patch: chart/Chart.yaml: edit 0: old_text was not found in the file; nothing was committed',
      ].join('\n'),
    );

    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
    });
    await expect(
      patch({
        files: [
          { file_path: 'chart/values.yaml', edits: [{ old_text: 'cpu: 9', new_text: 'x' }] },
          { file_path: 'chart/Chart.yaml', edits: [{ old_text: 'version: 9', new_text: 'x' }] },
        ],
      }),
    ).rejects.toThrow(
      [
        'manage_files patch: 2 files cannot be patched, nothing was committed:',
        '- manage_files patch: chart/values.yaml: edit 0: old_text was not found in the file; nothing was committed',
        '- manage_files patch: chart/Chart.yaml: edit 0: old_text was not found in the file; nothing was committed',
      ].join('\n'),
    );
    expect(sent(COMMIT)).toHaveLength(0);
  });

  it('refuses a stale expected version of one file before writing, with its current id', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c2'),
      'GET /repository/commits?ref_name=c1&path=chart%2FChart.yaml&per_page=1': () =>
        json([{ id: 'c1' }]),
    });
    await expect(
      patch({
        files: [
          {
            file_path: 'chart/values.yaml',
            edits: [{ old_text: 'cpu: 500m', new_text: 'cpu: 750m' }],
            expected_last_commit_id: 'v1',
          },
          {
            file_path: 'chart/Chart.yaml',
            edits: [{ old_text: 'version: 1.0.0', new_text: 'version: 1.1.0' }],
            expected_last_commit_id: 'c1',
          },
        ],
      }),
    ).rejects.toThrow(
      'manage_files patch: chart/Chart.yaml: the file changed since it was read; its last_commit_id is now c2',
    );
    expect(sent(COMMIT)).toHaveLength(0);
  });

  it('reports GitLab refusing a file that changed on the moving branch, naming it', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
      [COMMIT]: () =>
        json(
          { message: 'The file has changed since you started editing it: chart/Chart.yaml' },
          400,
          'Bad Request',
        ),
    });
    await expect(patch()).rejects.toThrow(
      'manage_files patch: chart/Chart.yaml changed between reading and writing it, and GitLab refused the commit, so nothing was committed',
    );
  });

  it('still reports a moved file as a conflict when GitLab does not name it', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
      [COMMIT]: () =>
        json({ message: 'The file has changed since you started editing it' }, 400, 'Bad Request'),
    });
    await expect(patch()).rejects.toThrow(
      'manage_files patch: a file changed between reading and writing it, and GitLab refused the commit',
    );
  });

  it('keeps the refusals of the other files on the failed read, still classified by status', async () => {
    route({
      [VALUES_RAW]: () => json({ message: 'boom' }, 500, 'Internal Server Error'),
      [CHART_RAW]: () => json({ message: '404 File Not Found' }, 404, 'Not Found'),
    });
    // The refusal the failure would otherwise hide still reaches the caller, so the next
    // attempt fixes that file too; the failure's own line stays last, so its status is still
    // parsed and it is still classified as a transient server error.
    const error = await patch().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toBe(
      [
        'manage_files patch: nothing was committed; besides the failure below, 1 file cannot be patched:',
        '- manage_files patch: chart/Chart.yaml: not a file at main; patch changes existing files, create one with action single',
        'GitLab API error: 500 Internal Server Error - {"message":"boom"}',
      ].join('\n'),
    );
    expect(parseGitLabApiError(message)?.status).toBe(500);
    expect(classifyError(error)).toBe('transient');
    expect(sent(COMMIT)).toHaveLength(0);
  });

  it('counts every refused file ahead of the failed read', async () => {
    route({
      [VALUES_RAW]: () => json({ message: 'boom' }, 502, 'Bad Gateway'),
      [CHART_RAW]: () => json({ message: '404 File Not Found' }, 404, 'Not Found'),
      'GET /repository/files/chart%2FNOTES.txt/raw?ref=main': () =>
        json({ message: '404 File Not Found' }, 404, 'Not Found'),
    });
    const error = await patch({
      files: [
        { file_path: 'chart/values.yaml', edits: [{ old_text: 'a', new_text: 'b' }] },
        { file_path: 'chart/Chart.yaml', edits: [{ old_text: 'a', new_text: 'b' }] },
        { file_path: 'chart/NOTES.txt', edits: [{ old_text: 'a', new_text: 'b' }] },
      ],
    }).catch((reason: unknown) => reason);
    const { message } = error as Error;
    expect(message.split('\n')[0]).toBe(
      'manage_files patch: nothing was committed; besides the failure below, 2 files cannot be patched:',
    );
    expect(parseGitLabApiError(message)?.status).toBe(502);
  });

  it('propagates a failed read as it is when no other file was refused', async () => {
    route({
      [VALUES_RAW]: () => json({ message: 'boom' }, 500, 'Internal Server Error'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
    });
    const error = await patch().catch((reason: unknown) => reason);
    expect((error as Error).message).toBe(
      'GitLab API error: 500 Internal Server Error - {"message":"boom"}',
    );
  });

  it('propagates other commit failures as they are', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
      [COMMIT]: () => json({ message: 'You are not allowed to push' }, 403, 'Forbidden'),
    });
    await expect(patch()).rejects.toThrow(/403/);
  });

  it('fails on a commit response without an id', async () => {
    route({
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
      [COMMIT]: () => json({ unexpected: true }, 201, 'Created'),
    });
    await expect(patch()).rejects.toThrow('GitLab API error: unexpected commit response');
  });

  it('refuses a file listed twice before reading anything', async () => {
    await expect(
      patch({
        files: [
          { file_path: 'chart/values.yaml', edits: [{ old_text: 'a', new_text: 'b' }] },
          { file_path: 'chart/values.yaml', edits: [{ old_text: 'c', new_text: 'd' }] },
        ],
      }),
    ).rejects.toThrow(
      'manage_files patch: chart/values.yaml is listed more than once; put all its edits in one entry',
    );
    expect(mockEnhancedFetch).not.toHaveBeenCalled();
  });

  it('bounds the preview of all files together', async () => {
    // Each diff takes about 42 KB (2600 lines removed and added, 8 bytes each): the first fits
    // the shared budget, the second no longer does.
    const big = (prefix: string) =>
      Array.from({ length: 2600 }, (_, i) => `${prefix}-${String(i).padStart(4, '0')}\n`).join('');
    const a = big('a');
    const b = big('b');
    route({
      [VALUES_RAW]: () => rawFile(a, 'v1'),
      [CHART_RAW]: () => rawFile(b, 'c1'),
    });
    const result = (await patch({
      dry_run: true,
      files: [
        { file_path: 'chart/values.yaml', edits: [{ old_text: a, new_text: a.toUpperCase() }] },
        { file_path: 'chart/Chart.yaml', edits: [{ old_text: b, new_text: b.toUpperCase() }] },
      ],
    })) as { files: Array<{ diff: string; diff_truncated?: boolean }> };
    expect(result.files[0].diff_truncated).toBeUndefined();
    expect(result.files[0].diff).toContain('+A-2599');
    expect(result.files[1].diff_truncated).toBe(true);
    const total = result.files.reduce((sum, file) => sum + Buffer.byteLength(file.diff), 0);
    expect(total).toBeLessThanOrEqual(DIFF_MAX_BYTES);
  });

  it('reports a failed read that is not an Error together with the refusals', async () => {
    mockEnhancedFetch.mockImplementation((url: string | URL | Request) => {
      if (String(url).includes('values.yaml')) return Promise.reject('socket hang up');
      return Promise.resolve(json({ message: '404 File Not Found' }, 404, 'Not Found'));
    });
    const error = await patch().catch((reason: unknown) => reason);
    expect((error as Error).message).toBe(
      [
        'manage_files patch: nothing was committed; besides the failure below, 1 file cannot be patched:',
        '- manage_files patch: chart/Chart.yaml: not a file at main; patch changes existing files, create one with action single',
        'socket hang up',
      ].join('\n'),
    );
    expect((error as Error).cause).toBe('socket hang up');
  });

  it('reads a new branch at start_branch and commits it from there', async () => {
    route({
      'GET /repository/branches/release': () =>
        json({ message: '404 Branch Not Found' }, 404, 'Not Found'),
      [VALUES_RAW]: () => rawFile(values, 'v1'),
      [CHART_RAW]: () => rawFile(chart, 'c1'),
      [COMMIT]: () => json({ id: NEW_COMMIT }, 201, 'Created'),
    });
    await patch({ branch: 'release', start_branch: 'main' });
    expect(JSON.parse(String(sent(COMMIT)[0].body))).toMatchObject({
      branch: 'release',
      start_branch: 'main',
    });
  });

  it('validates the files list in the tool schema', async () => {
    await expect(patch({ files: [] })).rejects.toThrow();
    await expect(
      patch({
        files: Array.from({ length: PATCH_MAX_FILES + 1 }, (_, i) => ({
          file_path: `f${i}`,
          edits: [{ old_text: 'a', new_text: 'b' }],
        })),
      }),
    ).rejects.toThrow();
    expect(mockEnhancedFetch).not.toHaveBeenCalled();
  });

  it('advertises a flat schema a client can build both patch and batch requests from', () => {
    // batch and patch both name their list `files` with different items: the flat schema the
    // default mode advertises must accept each, as clients validate against it before calling.
    const flat = flattenDiscriminatedUnion(filesToolRegistry.get('manage_files')!.inputSchema);
    const validate = new Ajv2020({ strict: false }).compile(flat);
    const base = { project_id: 'group/project', branch: 'main', commit_message: 'Release 1.1' };
    const patchRequest = {
      ...base,
      action: 'patch',
      files: [
        {
          file_path: 'chart/values.yaml',
          edits: [{ old_text: 'cpu: 500m', new_text: 'cpu: 750m', replace_all: false }],
          expected_last_commit_id: 'v1',
        },
      ],
    };
    const batchRequest = {
      ...base,
      action: 'batch',
      files: [{ file_path: 'chart/values.yaml', content: 'replicas: 3\n' }],
    };
    expect({ valid: validate(patchRequest), errors: validate.errors }).toEqual({
      valid: true,
      errors: null,
    });
    expect({ valid: validate(batchRequest), errors: validate.errors }).toEqual({
      valid: true,
      errors: null,
    });
  });
});
