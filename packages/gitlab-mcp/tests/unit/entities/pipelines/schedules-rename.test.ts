import {
  getFilteredPipelinesTools,
  pipelinesToolRegistry,
} from '../../../../src/entities/pipelines/registry';
import { getUnavailableActions } from '../../../../src/services/InstanceCapabilities';
import {
  installFetchMock,
  lastFetchCall,
  mockEnhancedFetch,
  mockOk,
} from '../../helpers/fetch-mock';

jest.mock('../../../../src/utils/fetch', () => ({ enhancedFetch: jest.fn() }));
installFetchMock();

const browse = (args: Record<string, unknown>) =>
  pipelinesToolRegistry.get('browse_pipelines')!.handler({ project_id: 'group/repo', ...args });
const manage = (args: Record<string, unknown>) =>
  pipelinesToolRegistry.get('manage_pipeline')!.handler({ project_id: 'group/repo', ...args });

const mockStatus = (status: number) =>
  mockEnhancedFetch.mockResolvedValueOnce({
    ok: false,
    status,
    statusText: 'Forbidden',
    json: jest.fn().mockResolvedValue({ message: '403 Forbidden' }),
    text: jest.fn().mockResolvedValue('{"message":"403 Forbidden"}'),
  } as unknown as Response);

// A schedule as GitLab 19.5 lists it for a user allowed to read its inputs.
const SCHEDULE = {
  id: 13,
  description: 'Nightly build',
  ref: 'main',
  cron: '0 2 * * *',
  cron_timezone: 'UTC',
  next_run_at: '2026-11-30T02:00:00.000Z',
  active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-02-01T00:00:00.000Z',
  owner: {
    id: 7,
    username: 'ops',
    name: 'Ops Bot',
    state: 'active',
    avatar_url: 'https://gitlab.example.com/a.png',
    web_url: 'https://gitlab.example.com/ops',
  },
  inputs: [
    { name: 'environment', value: 'production' },
    { name: 'token_hint', value: 'secret-ish' },
  ],
};

describe('browse_pipelines schedules', () => {
  it('lists one page of active schedules', async () => {
    mockOk([SCHEDULE]);

    await browse({ action: 'schedules', schedule_scope: 'active', per_page: 5, page: 2 });

    const [url] = lastFetchCall();
    expect(url).toContain('/api/v4/projects/group%2Frepo/pipeline_schedules?');
    expect(url).toContain('scope=active');
    expect(url).toContain('per_page=5');
    expect(url).toContain('page=2');
  });

  it('sends no scope when both active and inactive are wanted', async () => {
    mockOk([]);

    await expect(browse({ action: 'schedules' })).resolves.toEqual([]);
    expect(lastFetchCall()[0]).not.toContain('scope=');
  });

  // Input values may be secrets: only their names and the definition come back.
  it('returns the definition with a compact owner and input names only', async () => {
    mockOk([SCHEDULE]);

    const [schedule] = (await browse({ action: 'schedules' })) as Record<string, unknown>[];

    expect(schedule).toEqual({
      id: 13,
      description: 'Nightly build',
      ref: 'main',
      cron: '0 2 * * *',
      cron_timezone: 'UTC',
      next_run_at: '2026-11-30T02:00:00.000Z',
      active: true,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-02-01T00:00:00.000Z',
      owner: { id: 7, username: 'ops', name: 'Ops Bot' },
      input_names: ['environment', 'token_hint'],
    });
    expect(JSON.stringify(schedule)).not.toContain('production');
  });

  // Older releases list no inputs, and a schedule can lose its owner.
  it('leaves out input names and keeps a null owner when GitLab has none', async () => {
    const { inputs: _inputs, ...older } = SCHEDULE;
    mockOk([{ ...older, owner: null }]);

    const [schedule] = (await browse({ action: 'schedules' })) as Record<string, unknown>[];

    expect(schedule.owner).toBeNull();
    expect(schedule).not.toHaveProperty('input_names');
  });

  it('rejects a scope GitLab does not know', async () => {
    await expect(browse({ action: 'schedules', schedule_scope: 'paused' })).rejects.toThrow();
    expect(mockEnhancedFetch).not.toHaveBeenCalled();
  });

  it('passes a permission denial through', async () => {
    mockStatus(403);

    await expect(browse({ action: 'schedules' })).rejects.toThrow('403');
  });

  it('refuses a response that is not a schedule list', async () => {
    mockOk({ message: 'unexpected' });

    await expect(browse({ action: 'schedules' })).rejects.toThrow(
      'Unexpected pipeline schedules response',
    );
  });
});

describe('manage_pipeline rename', () => {
  it('sets the trimmed name and returns the updated pipeline', async () => {
    const pipeline = { id: 18, status: 'success', name: 'Deploy to production' };
    mockOk(pipeline);

    await expect(
      manage({ action: 'rename', pipeline_id: '18', name: '  Deploy to production  ' }),
    ).resolves.toEqual(pipeline);

    const [url, init] = lastFetchCall();
    expect(url).toBe(
      'https://gitlab.example.com/api/v4/projects/group%2Frepo/pipelines/18/metadata',
    );
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(init?.body as string)).toEqual({ name: 'Deploy to production' });
  });

  it.each(['', '   '])('refuses a blank name %j without writing', async (name) => {
    await expect(manage({ action: 'rename', pipeline_id: '18', name })).rejects.toThrow(
      'name must not be blank',
    );
    expect(mockEnhancedFetch).not.toHaveBeenCalled();
  });

  it('refuses a name longer than GitLab stores', async () => {
    await expect(
      manage({ action: 'rename', pipeline_id: '18', name: 'x'.repeat(256) }),
    ).rejects.toThrow();
    expect(mockEnhancedFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['another name', { id: 18, name: 'Old name' }],
    ['no name', { id: 18 }],
  ])('reports a rename GitLab answered with %s', async (_case, answer) => {
    mockOk(answer);

    await expect(
      manage({ action: 'rename', pipeline_id: '18', name: 'Deploy to production' }),
    ).rejects.toThrow("GitLab answered without the new pipeline name 'Deploy to production'");
  });

  it('passes a permission denial through', async () => {
    mockStatus(403);

    await expect(manage({ action: 'rename', pipeline_id: '18', name: 'Deploy' })).rejects.toThrow(
      '403',
    );
  });
});

describe('pipeline schedules and rename availability', () => {
  const unavailable = (tool: string, version: string) =>
    getUnavailableActions(pipelinesToolRegistry.get(tool)!.requirements, {
      version,
      tier: 'free',
    });

  // The metadata endpoint arrived in 16.6; older instances have no way to name a pipeline.
  it.each([
    ['16.5.9', true],
    ['16.6.0', false],
  ])('hides rename on GitLab %s: %s', (version, hidden) => {
    expect(unavailable('manage_pipeline', version).has('rename')).toBe(hidden);
  });

  it('offers schedules from GitLab 16.0', () => {
    expect(unavailable('browse_pipelines', '16.0.0').has('schedules')).toBe(false);
  });

  // Read-only mode keeps browse_pipelines with schedules and drops the tool that renames.
  it('keeps schedules and drops rename in read-only mode', () => {
    const tools = getFilteredPipelinesTools(true);

    expect(tools.map((tool) => tool.name)).toEqual(['browse_pipelines']);
    expect(JSON.stringify(tools[0].inputSchema)).toContain('"schedules"');
    expect(JSON.stringify(tools[0].inputSchema)).not.toContain('"rename"');
  });
});
