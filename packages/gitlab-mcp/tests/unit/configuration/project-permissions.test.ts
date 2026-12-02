/**
 * The account's rights in a project narrow the tool list and name the missing right on a
 * call. Whatever is unknown (a group, a numeric id, a failed read) narrows and refuses
 * nothing: GitLab still decides.
 */

const mockRequest = jest.fn();
jest.mock('../../../src/services/ConnectionManager', () => ({
  ConnectionManager: {
    getInstance: () => ({ getClient: () => ({ request: mockRequest }) }),
  },
}));
jest.mock('../../../src/utils/gitlab-base-url', () => ({
  getGitLabBaseUrl: () => 'https://gitlab.example.com',
}));
jest.mock('../../../src/logger', () => ({ logWarn: jest.fn() }));

import { runWithCaller, type Caller } from '../../../src/configuration/caller';
import { buildPolicy, type EffectivePolicy } from '../../../src/configuration/policy';
import {
  clearProjectPermissionCache,
  permissionRejection,
  readPermissions,
  withPermissionLimits,
} from '../../../src/configuration/project-permissions';
import type { ScopeConfig } from '../../../src/profiles/types';

const caller: Caller = {
  accountKey: 'gitlab:https://gitlab.example.com#7',
  sessionKey: 'sess',
  accountLabel: 'dev@example',
  instanceUrl: 'https://gitlab.example.com',
  oauth: true,
};

/** Rights per project path; a path left out is not visible to the account. */
function rights(byPath: Record<string, Record<string, boolean>>): void {
  mockRequest.mockImplementation(async (_doc: unknown, { path }: { path: string }) => ({
    project: byPath[path] ? { userPermissions: byPath[path] } : null,
  }));
}

function scoped(scope: ScopeConfig, denied: string[] = []): EffectivePolicy {
  return { ...buildPolicy({ denied_actions: denied }, {}), scope };
}

const deniedOf = (policy: EffectivePolicy, tool: string): string[] =>
  [...(policy.deniedActions.get(tool) ?? [])].sort();

describe('project permissions', () => {
  beforeEach(() => {
    mockRequest.mockReset();
    clearProjectPermissionCache();
  });

  describe('tool list', () => {
    it('leaves out an action no project of the scope grants', async () => {
      rights({
        'team/app': { createMergeRequestFrom: false, removeProject: false, pushCode: true },
        'team/api': { createMergeRequestFrom: false, removeProject: true, pushCode: false },
      });

      const policy = await withPermissionLimits(
        scoped({ projects: ['team/app', 'team/api'] }),
        caller,
      );

      expect(deniedOf(policy, 'manage_merge_request')).toEqual(['create']);
      // One project granting a right keeps the action: the scope's list is the union.
      expect(deniedOf(policy, 'manage_project')).not.toContain('delete');
      expect(deniedOf(policy, 'manage_ref')).toEqual([]);
    });

    // A reporter can still create a personal snippet or a merge request pipeline, so an
    // action only some calls of which need the right is never left out.
    it('keeps an action only some calls of which need the right', async () => {
      rights({ 'team/app': { createSnippet: false, createPipeline: false, createWiki: false } });

      const policy = await withPermissionLimits(scoped({ project: 'team/app' }), caller);

      expect(deniedOf(policy, 'manage_snippet')).toEqual([]);
      expect(deniedOf(policy, 'manage_pipeline')).toEqual([]);
      expect(deniedOf(policy, 'manage_wiki')).toEqual([]);
    });

    it('keeps the actions the preset already denies', async () => {
      rights({ 'team/app': { archiveProject: false } });

      const policy = await withPermissionLimits(
        scoped({ project: 'team/app' }, ['manage_project:update']),
        caller,
      );

      expect(deniedOf(policy, 'manage_project')).toEqual(['archive', 'unarchive', 'update']);
    });

    it.each<[string, ScopeConfig]>([
      ['a group', { group: 'team' }],
      ['projects and a group', { projects: ['team/app'], groups: ['other'] }],
      ['a project known by id', { projects: ['team/app', '42'] }],
    ])('reads nothing for a scope with %s', async (_case, scope) => {
      rights({ 'team/app': { createMergeRequestFrom: false } });

      const policy = await withPermissionLimits(scoped(scope), caller);

      expect(deniedOf(policy, 'manage_merge_request')).toEqual([]);
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('reads nothing without a scope', async () => {
      const policy = buildPolicy(undefined, {});
      await expect(withPermissionLimits(policy, caller)).resolves.toBe(policy);
      expect(mockRequest).not.toHaveBeenCalled();
    });

    // A project the account cannot see, or a failed read, decides nothing.
    it.each([
      ['an unknown project', () => rights({})],
      ['a failed read', () => mockRequest.mockRejectedValue(new Error('secret body'))],
    ])('leaves out nothing for %s', async (_case, arrange) => {
      arrange();

      const policy = await withPermissionLimits(scoped({ project: 'team/app' }), caller);

      expect(deniedOf(policy, 'manage_merge_request')).toEqual([]);
    });
  });

  describe('call', () => {
    const call = (tool: string, args: Record<string, unknown>) =>
      runWithCaller(caller, () => permissionRejection(tool, args));

    it('names the right the account lacks in the target project', async () => {
      rights({ 'team/app': { adminWiki: false } });

      await expect(
        call('manage_wiki', { action: 'delete', namespace: 'team/app', slug: 'home' }),
      ).resolves.toEqual({
        action: 'delete',
        message:
          `'manage_wiki delete' needs the adminWiki permission in project "team/app", ` +
          'which dev@example does not have there.',
      });
    });

    // A path written with leading or trailing slashes names the same project; a run of
    // slashes inside it is read in linear time and stays part of the path.
    it('reads a project path without its leading and trailing slashes', async () => {
      rights({ 'team/app': { pushCode: false } });

      await expect(
        call('manage_ref', { action: 'create_branch', project_id: ' //team/app/// ', branch: 'x' }),
      ).resolves.toMatchObject({ action: 'create_branch' });
      expect(mockRequest.mock.lastCall?.[1]).toEqual({ path: 'team/app' });

      const slashes = `a${'/'.repeat(50_000)}b`;
      await expect(
        call('manage_ref', { action: 'create_branch', project_id: slashes, branch: 'x' }),
      ).resolves.toBeNull();
      expect(mockRequest.mock.lastCall?.[1]).toEqual({ path: slashes });
    });

    // GitLab's answer is external data: a shape the schema does not accept reads as rights
    // unknown, which refuses nothing.
    it('refuses nothing when the rights answer has an unexpected shape', async () => {
      const { logWarn } = jest.requireMock<{ logWarn: jest.Mock }>('../../../src/logger');
      mockRequest.mockResolvedValue({ project: { userPermissions: { pushCode: 'false' } } });

      await expect(
        call('manage_ref', { action: 'create_branch', project_id: 'team/app', branch: 'x' }),
      ).resolves.toBeNull();
      expect(logWarn).toHaveBeenCalledWith('Project permissions answer has an unexpected shape');
    });

    it('lets a call through when the account has the right', async () => {
      rights({ 'team/app': { pushCode: true } });

      await expect(
        call('manage_ref', { action: 'create_branch', project_id: 'team/app', branch: 'x' }),
      ).resolves.toBeNull();
    });

    // The merge request pipeline endpoint authorizes another ability, in a project that
    // may not be the one named.
    it('does not check a merge request pipeline against create_pipeline', async () => {
      rights({ 'team/app': { createPipeline: false } });

      await expect(
        call('manage_pipeline', { action: 'create', project_id: 'team/app', merge_request_iid: 3 }),
      ).resolves.toBeNull();
      await expect(
        call('manage_pipeline', { action: 'create', project_id: 'team/app', ref: 'main' }),
      ).resolves.toMatchObject({
        action: 'create',
        message: expect.stringContaining('createPipeline'),
      });
    });

    it.each([
      ['an unmapped action', 'manage_files', { action: 'single', project_id: 'team/app' }],
      ['a call without an action', 'manage_ref', { project_id: 'team/app' }],
      ['a numeric project id', 'manage_ref', { action: 'create_branch', project_id: '42' }],
      ['a project id given as a number', 'manage_ref', { action: 'create_branch', project_id: 42 }],
      ['a project it cannot see', 'manage_ref', { action: 'create_branch', project_id: 'x/y' }],
    ])('refuses nothing for %s', async (_case, tool, args) => {
      rights({ 'team/app': { pushCode: false } });

      await expect(call(tool, args)).resolves.toBeNull();
    });

    it('refuses nothing outside a caller', async () => {
      rights({ 'team/app': { pushCode: false } });

      await expect(
        permissionRejection('manage_ref', { action: 'create_branch', project_id: 'team/app' }),
      ).resolves.toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    // A listing and the calls after it read the rights once per account and project.
    it('reads the rights of a project once per account', async () => {
      rights({ 'team/app': { pushCode: false } });
      const args = { action: 'create_branch', project_id: 'team/app' };

      await call('manage_ref', args);
      await call('manage_ref', args);
      await runWithCaller({ ...caller, accountKey: 'gitlab:https://gitlab.example.com#8' }, () =>
        permissionRejection('manage_ref', args),
      );

      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    // The cache holds a bounded number of projects: past its capacity the oldest entry is
    // dropped and read again, while the newest ones stay cached.
    it('drops the oldest cached project past the capacity', async () => {
      rights({});
      const capacity = 1024;
      for (let i = 0; i <= capacity; i++) await readPermissions(caller, `team/p${i}`);
      expect(mockRequest).toHaveBeenCalledTimes(capacity + 1);

      await readPermissions(caller, `team/p${capacity}`);
      expect(mockRequest).toHaveBeenCalledTimes(capacity + 1);

      await readPermissions(caller, 'team/p0');
      expect(mockRequest).toHaveBeenCalledTimes(capacity + 2);
    });
  });
});
