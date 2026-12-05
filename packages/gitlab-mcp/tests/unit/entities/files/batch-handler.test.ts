import { filesToolRegistry } from '../../../../src/entities/files/registry';
import { installFetchMock, mockEnhancedFetch } from '../../helpers/fetch-mock';

jest.mock('../../../../src/utils/fetch', () => ({ enhancedFetch: jest.fn() }));
installFetchMock();

const API = 'https://gitlab.example.com/api/v4/projects/';
const SHA = '0123456789abcdef0123456789abcdef01234567';

function json(payload: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

/** Answer each request by its method and URL (relative to `projects/`); unrouted ones fail. */
function route(routes: Record<string, () => Response>): void {
  mockEnhancedFetch.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(url).replace(API, '')}`;
    const answer = routes[key];
    if (!answer) throw new Error(`unrouted request: ${key}`);
    return Promise.resolve(answer());
  });
}

const COMMIT = 'POST me%2Ffork/repository/commits';
const FORK = {
  id: 20,
  path_with_namespace: 'me/fork',
  forked_from_project: { id: 10, path_with_namespace: 'team/app' },
};
const fileMissing = () => json({ message: '404 File Not Found' }, 404, 'Not Found');
const branchMissing = () => json({ message: '404 Branch Not Found' }, 404, 'Not Found');

const batch = (args: Record<string, unknown> = {}) =>
  filesToolRegistry.get('manage_files')!.handler({
    action: 'batch',
    project_id: 'me/fork',
    branch: 'fix',
    commit_message: 'Fix',
    files: [
      { file_path: 'a.txt', content: 'A' },
      { file_path: 'b.txt', content: 'B' },
    ],
    ...args,
  });

/** The JSON body of the commit request. */
function commitBody(): Record<string, unknown> {
  const call = mockEnhancedFetch.mock.calls.find(
    ([url, init]) => `${init?.method ?? 'GET'} ${String(url).replace(API, '')}` === COMMIT,
  );
  return JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
}

describe('manage_files batch start points', () => {
  it('starts a new branch from start_sha without reading anything', async () => {
    route({ [COMMIT]: () => json({ id: 'new' }, 201, 'Created') });
    await batch({ start_sha: SHA });
    expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
    expect(commitBody()).toMatchObject({ branch: 'fix', start_sha: SHA });
    expect(commitBody()).not.toHaveProperty('start_branch');
  });

  it('refuses start_branch with start_sha before any request', async () => {
    await expect(batch({ start_branch: 'main', start_sha: SHA })).rejects.toThrow(
      'manage_files batch: start_branch and start_sha are mutually exclusive',
    );
    expect(mockEnhancedFetch).not.toHaveBeenCalled();
  });

  it('starts from the fork parent, sent as its ID', async () => {
    route({
      'GET me%2Ffork': () => json(FORK),
      [COMMIT]: () => json({ id: 'new' }, 201, 'Created'),
    });
    await batch({ start_project: 'Team/App', start_branch: 'main' });
    expect(commitBody()).toMatchObject({ start_project: 10, start_branch: 'main' });
  });

  it('drops a start_project that names the project itself, which GitLab 16 refuses', async () => {
    route({
      'GET me%2Ffork': () => json(FORK),
      'GET me%2Ffork/repository/branches/fix': branchMissing,
      [COMMIT]: () => json({ id: 'new' }, 201, 'Created'),
    });
    await batch({ start_project: '20', start_branch: 'main' });
    expect(commitBody()).not.toHaveProperty('start_project');
    expect(commitBody()).toMatchObject({ start_branch: 'main' });
  });

  it('refuses a project outside the fork relationship before reading from it', async () => {
    route({ 'GET me%2Ffork': () => json(FORK) });
    await expect(batch({ start_project: 'other/repo', overwrite: true })).rejects.toThrow(
      'manage_files batch: start_project other/repo is not the project me/fork was forked from',
    );
    expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
  });

  it('refuses a project that is not a fork at all', async () => {
    route({ 'GET me%2Ffork': () => json({ id: 20, path_with_namespace: 'me/fork' }) });
    await expect(batch({ start_project: 'team/app' })).rejects.toThrow(
      'is not the project me/fork was forked from',
    );
  });

  it('never matches files against a seed when the commit would use an existing branch', async () => {
    route({
      'GET me%2Ffork': () => json(FORK),
      'GET me%2Ffork/repository/branches/fix': () => json({ name: 'fix' }),
    });
    await expect(
      batch({ start_project: 'team/app', start_sha: SHA, overwrite: true }),
    ).rejects.toThrow(
      'manage_files batch: branch fix already exists; start_sha and start_project only start a new branch, so commit to it without them',
    );
    expect(mockEnhancedFetch).toHaveBeenCalledTimes(2);
  });

  it('checks which files exist in the fork parent at start_sha for a new branch', async () => {
    route({
      'GET me%2Ffork': () => json(FORK),
      'GET me%2Ffork/repository/branches/fix': branchMissing,
      [`GET 10/repository/files/a.txt?ref=${SHA}`]: () => json({ file_path: 'a.txt' }),
      [`GET 10/repository/files/b.txt?ref=${SHA}`]: fileMissing,
      [COMMIT]: () => json({ id: 'new' }, 201, 'Created'),
    });
    await batch({ start_project: 'team/app', start_sha: SHA, overwrite: true });
    expect(commitBody()).toMatchObject({
      start_project: 10,
      start_sha: SHA,
      actions: [
        { action: 'update', file_path: 'a.txt' },
        { action: 'create', file_path: 'b.txt' },
      ],
    });
  });

  it('checks the fork parent branch of the same name when no start is given', async () => {
    route({
      'GET me%2Ffork': () => json(FORK),
      'GET me%2Ffork/repository/branches/fix': branchMissing,
      'GET 10/repository/files/a.txt?ref=fix': fileMissing,
      'GET 10/repository/files/b.txt?ref=fix': fileMissing,
      [COMMIT]: () => json({ id: 'new' }, 201, 'Created'),
    });
    await batch({ start_project: 'team/app', overwrite: true });
    expect(commitBody()).toMatchObject({ start_project: 10 });
    expect(commitBody()).not.toHaveProperty('start_branch');
  });

  it('commits full contents onto an existing branch instead of its start_branch', async () => {
    route({
      'GET me%2Ffork/repository/branches/fix': () => json({ name: 'fix' }),
      'GET me%2Ffork/repository/files/a.txt?ref=fix': () => json({ file_path: 'a.txt' }),
      'GET me%2Ffork/repository/files/b.txt?ref=fix': fileMissing,
      [COMMIT]: () => json({ id: 'new' }, 201, 'Created'),
    });
    await batch({ start_branch: 'main', overwrite: true });
    expect(commitBody()).not.toHaveProperty('start_branch');
    expect(commitBody()).toMatchObject({
      actions: [
        { action: 'update', file_path: 'a.txt' },
        { action: 'create', file_path: 'b.txt' },
      ],
    });
  });

  it('fails the batch, writing nothing, when a file check fails with a non-Error', async () => {
    // Only a 404 naming the file means it is missing; anything else is not taken as "create".
    mockEnhancedFetch.mockImplementation((url: string | URL | Request) =>
      String(url).includes('/repository/files/')
        ? Promise.reject('socket hang up')
        : Promise.resolve(json({ name: 'fix' })),
    );
    await expect(batch({ overwrite: true })).rejects.toBe('socket hang up');
    expect(
      mockEnhancedFetch.mock.calls.some(([, init]) => (init?.method ?? 'GET') === 'POST'),
    ).toBe(false);
  });
});
