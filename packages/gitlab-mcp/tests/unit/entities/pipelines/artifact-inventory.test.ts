import { pipelinesToolRegistry } from '../../../../src/entities/pipelines/registry';
import { runInCallScope } from '../../../../src/configuration/call-scope';
import { ScopeEnforcer } from '../../../../src/profiles/scope-enforcer';
import { instanceAtLeast } from '../../../../src/entities/instance-version';
import { installFetchMock, mockEnhancedFetch } from '../../helpers/fetch-mock';

jest.mock('../../../../src/utils/fetch', () => ({ enhancedFetch: jest.fn() }));
jest.mock('../../../../src/entities/instance-version', () => ({
  ...jest.requireActual<object>('../../../../src/entities/instance-version'),
  instanceAtLeast: jest.fn(),
}));
installFetchMock();
const mockInstanceAtLeast = jest.mocked(instanceAtLeast);
beforeEach(() => mockInstanceAtLeast.mockReturnValue(true));

const PIPELINE = '/api/v4/projects/test%2Fproject/pipelines/100';

interface Row {
  id: number;
  [field: string]: unknown;
}

const archive = { file_type: 'archive', filename: 'artifacts.zip', file_format: 'zip', size: 2048 };
const junit = { file_type: 'junit', filename: 'junit.xml.gz', file_format: 'gzip', size: 310 };
const trace = { file_type: 'trace', filename: 'job.log', file_format: null, size: 900 };
const metadata = {
  file_type: 'metadata',
  filename: 'metadata.gz',
  file_format: 'gzip',
  size: 120,
};

const job = (id: number, artifacts: object[], extra: Record<string, unknown> = {}): Row => ({
  id,
  name: `job-${id}`,
  stage: 'test',
  status: 'success',
  web_url: `https://gitlab.example.com/test/project/-/jobs/${id}`,
  artifacts,
  artifacts_expire_at: null,
  ...extra,
});

const bridge = (id: number, downstream: { id: number; project_id: number } | null): Row => ({
  id,
  name: `trigger-${id}`,
  stage: 'deploy',
  status: 'success',
  downstream_pipeline: downstream,
});

/**
 * Answer GitLab by path: a listing as one or more pages (rows marked `retried` only with
 * include_retried, as GitLab does), a single resource, or an HTTP status.
 */
function serve(routes: Record<string, Row[][] | { resource: object } | number>): void {
  mockEnhancedFetch.mockImplementation(async (input) => {
    const url = new URL(String(input));
    const route = routes[url.pathname];
    if (route === undefined) throw new Error(`unexpected request ${url.pathname}`);
    if (typeof route === 'number')
      return new Response('{"message":"404 Not found"}', { status: route, statusText: 'Error' });
    if (!Array.isArray(route)) return new Response(JSON.stringify(route.resource));
    const page = Number(url.searchParams.get('page') ?? '1');
    const retried = url.searchParams.get('include_retried') === 'true';
    const rows = (route[page - 1] ?? []).filter((row) => retried || row.retried !== true);
    return new Response(JSON.stringify(rows.map(({ retried: _r, ...row }) => row)), {
      headers: { 'x-next-page': page < route.length ? String(page + 1) : '' },
    });
  });
}

const inventory = (args: Record<string, unknown> = {}) =>
  pipelinesToolRegistry.get('browse_pipelines')!.handler({
    action: 'artifacts',
    project_id: 'test/project',
    pipeline_id: '100',
    ...args,
  }) as Promise<Record<string, unknown>>;

const requested = (pattern: RegExp) =>
  mockEnhancedFetch.mock.calls.map(([url]) => String(url)).filter((url) => pattern.test(url));

describe('browse_pipelines artifacts', () => {
  // The inventory comes from the job listing alone: a JUnit report is read by its type, the
  // archive by a path inside it, the job log and the archive index are not artifacts to read,
  // and no archive or log is downloaded.
  it('inventories a JUnit report and a ZIP archive from the job listing only', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [
        [
          job(1, [archive, junit, trace, metadata], {
            artifacts_expire_at: '2026-12-01T00:00:00.000Z',
          }),
        ],
      ],
    });

    const result = await inventory();

    expect(result).toEqual({
      project_id: 'test/project',
      pipeline_id: '100',
      jobs: [
        {
          job_id: '1',
          name: 'job-1',
          stage: 'test',
          status: 'success',
          web_url: 'https://gitlab.example.com/test/project/-/jobs/1',
          // A past time is passed on as GitLab reports it, never turned into "expired".
          artifacts_expire_at: '2026-12-01T00:00:00.000Z',
          artifacts: [
            { ...archive, read_with: 'artifact_path' },
            { ...junit, read_with: 'report_type' },
          ],
        },
      ],
      jobs_listed: 1,
      next_page: null,
    });
    expect(requested(/\/artifacts|\/trace/)).toEqual([]);
  });

  // Continuation is over jobs: a page whose jobs have no artifacts still says where to go
  // next, and the second page carries the artifacts.
  it('continues across two pages, through a page without artifacts', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [[job(1, [trace]), job(2, [])], [job(3, [archive])]],
    });

    const first = await inventory({ per_page: 2 });
    expect(first).toMatchObject({ jobs: [], jobs_listed: 2, next_page: 2 });

    const second = await inventory({ per_page: 2, page: first.next_page });
    expect(second).toMatchObject({
      jobs: [expect.objectContaining({ job_id: '3' })],
      jobs_listed: 1,
      next_page: null,
    });
    expect(requested(/\/jobs\?/)).toEqual([
      expect.stringMatching(/per_page=2&page=1$/),
      expect.stringMatching(/per_page=2&page=2$/),
    ]);
  });

  // A retried job's superseded attempt keeps its own artifacts; it is listed, under its own
  // job ID for artifact_file, only when retried jobs are asked for.
  it('lists the artifacts of a superseded attempt only with include_retried', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [
        [job(5, [archive], { retried: true }), job(6, [archive], { name: 'job-5' })],
      ],
    });

    const latest = await inventory();
    expect((latest.jobs as Array<{ job_id: string }>).map((entry) => entry.job_id)).toEqual(['6']);

    const all = await inventory({ include_retried: true });
    expect((all.jobs as Array<{ job_id: string }>).map((entry) => entry.job_id)).toEqual([
      '5',
      '6',
    ]);
  });

  // Before GitLab can serve a report by type, a report entry has no artifact_file read.
  it('offers no report read before GitLab serves reports by type', async () => {
    mockInstanceAtLeast.mockReturnValue(false);
    serve({ [`${PIPELINE}/jobs`]: [[job(1, [archive, junit])]] });

    const result = await inventory();

    expect((result.jobs as Array<{ artifacts: unknown[] }>)[0].artifacts).toEqual([
      { ...archive, read_with: 'artifact_path' },
      { ...junit, read_with: null },
    ]);
  });

  // Downstream pipelines are only listed when asked for, one level down: the trigger
  // listing is not read by default and the targets' jobs are never read here.
  it('does not read trigger jobs unless downstream targets are asked for', async () => {
    serve({ [`${PIPELINE}/jobs`]: [[job(1, [archive])]] });

    const result = await inventory();

    expect(result).not.toHaveProperty('downstream');
    expect(requested(/\/bridges/)).toEqual([]);
  });

  // A readable child pipeline comes back with the project and pipeline to inventory next;
  // an out-of-scope target and a hidden one are reported by their trigger job alone, a
  // trigger without a pipeline says so, and a failed read is unreadable, not hidden.
  it('reports downstream targets and the boundary of each unreadable one', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [[]],
      [`${PIPELINE}/bridges`]: [
        [
          bridge(10, { id: 300, project_id: 56 }),
          bridge(11, { id: 200, project_id: 55 }),
          bridge(12, { id: 400, project_id: 57 }),
          bridge(13, null),
          bridge(14, { id: 500, project_id: 58 }),
          bridge(15, { id: 301, project_id: 56 }),
        ],
      ],
      '/api/v4/projects/55': { resource: { path_with_namespace: 'other/secret' } },
      '/api/v4/projects/56': { resource: { path_with_namespace: 'team/child' } },
      '/api/v4/projects/57': { resource: { path_with_namespace: 'team/hidden' } },
      '/api/v4/projects/58': { resource: { path_with_namespace: 'team/broken' } },
      '/api/v4/projects/56/pipelines/300': {
        resource: { id: 300, status: 'success', web_url: 'https://gitlab.example.com/p/300' },
      },
      '/api/v4/projects/56/pipelines/301': {
        resource: { id: 301, status: 'failed', web_url: 'https://gitlab.example.com/p/301' },
      },
      '/api/v4/projects/57/pipelines/400': 404,
      '/api/v4/projects/58/pipelines/500': 500,
    });

    const scope = new ScopeEnforcer({ projects: ['test/project'], groups: ['team'] });
    const result = await runInCallScope(scope, () => inventory({ downstream_targets: true }));

    const by = (id: number) => ({ job_id: String(id), name: `trigger-${id}`, status: 'success' });
    expect(result.downstream).toEqual([
      {
        bridge: by(10),
        project_id: '56',
        pipeline_id: '300',
        status: 'success',
        web_url: 'https://gitlab.example.com/p/300',
      },
      { bridge: by(11), unavailable: 'out_of_scope' },
      { bridge: by(12), unavailable: 'not_visible' },
      { bridge: by(13), unavailable: 'no_downstream_pipeline' },
      { bridge: by(14), unavailable: 'unreadable' },
      {
        bridge: by(15),
        project_id: '56',
        pipeline_id: '301',
        status: 'failed',
        web_url: 'https://gitlab.example.com/p/301',
      },
    ]);
    expect(result.downstream_complete).toBe(true);
    // Two triggers into one project share its scope lookup.
    expect(requested(/\/projects\/56$/)).toHaveLength(1);
    // Nothing of the out-of-scope project's pipeline is requested.
    expect(requested(/\/projects\/55\/pipelines/)).toEqual([]);
    expect(requested(/\/pipelines\/(300|400|500)\/jobs/)).toEqual([]);
  });

  // A retried trigger started a pipeline of its own, with its own artifacts: with retried
  // jobs asked for, the superseded trigger's pipeline is listed beside the latest one.
  it('lists the pipeline a superseded trigger started only with include_retried', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [[]],
      [`${PIPELINE}/bridges`]: [
        [
          { ...bridge(10, { id: 300, project_id: 56 }), retried: true },
          bridge(11, { id: 301, project_id: 56 }),
        ],
      ],
      '/api/v4/projects/56/pipelines/300': {
        resource: { id: 300, status: 'failed', web_url: 'https://gitlab.example.com/p/300' },
      },
      '/api/v4/projects/56/pipelines/301': {
        resource: { id: 301, status: 'success', web_url: 'https://gitlab.example.com/p/301' },
      },
    });

    const pipelines = (result: Record<string, unknown>) =>
      (result.downstream as Array<{ pipeline_id: string }>).map((target) => target.pipeline_id);
    expect(pipelines(await inventory({ downstream_targets: true }))).toEqual(['301']);
    expect(
      pipelines(await inventory({ downstream_targets: true, include_retried: true })),
    ).toEqual(['300', '301']);
  });

  // More trigger jobs than one listing page leaves the downstream list incomplete.
  it('marks the downstream list incomplete past one page of trigger jobs', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [[]],
      [`${PIPELINE}/bridges`]: [[bridge(10, null)], [bridge(11, null)]],
    });

    const result = await inventory({ downstream_targets: true });

    expect(result.downstream).toEqual([
      expect.objectContaining({ unavailable: 'no_downstream_pipeline' }),
    ]);
    expect(result.downstream_complete).toBe(false);
  });

  // Fields GitLab leaves out come back as null rather than guessed, an artifact type
  // artifact_file cannot read gets no read, and a job without an artifacts field is skipped.
  it('keeps absent fields null and offers no read for an unreadable type', async () => {
    serve({
      [`${PIPELINE}/jobs`]: [
        [job(1, [{ file_type: 'lsif' }]), { ...job(2, []), artifacts: undefined }],
      ],
    });

    const result = await inventory({ page: 1 });

    expect(result.jobs).toEqual([
      expect.objectContaining({
        job_id: '1',
        artifacts: [
          { file_type: 'lsif', filename: null, file_format: null, size: null, read_with: null },
        ],
      }),
    ]);
    expect(result.jobs_listed).toBe(2);
  });

  // A listing GitLab answers in an unexpected shape fails the call instead of inventing jobs.
  it('fails on an unexpected job listing', async () => {
    serve({ [`${PIPELINE}/jobs`]: [[{ id: 1 }]] });
    await expect(inventory()).rejects.toThrow('GitLab returned an unexpected job listing');
  });
});
