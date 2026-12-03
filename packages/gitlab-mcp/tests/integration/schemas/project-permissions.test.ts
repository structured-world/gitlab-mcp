/**
 * The account's rights read from a real GitLab: the query's fields exist on the instance and
 * come back as booleans, and the test token, which created the test project, may perform
 * every mapped action there, so nothing is left out of the list or refused.
 */

import { runWithCaller, type Caller } from '../../../src/configuration/caller';
import { buildPolicy } from '../../../src/configuration/policy';
import {
  clearProjectPermissionCache,
  permissionRejection,
  readPermissions,
  withPermissionLimits,
} from '../../../src/configuration/project-permissions';
import { getTestData } from '../../setup/testConfig';
import { IntegrationTestHelper } from '../helpers/registry-helper';

describe('project permissions on GitLab', () => {
  let projectPath: string;
  let caller: Caller;

  beforeAll(async () => {
    await new IntegrationTestHelper().initialize();
    projectPath = getTestData().project!.path_with_namespace;
    caller = {
      accountKey: 'token:integration',
      sessionKey: 'integration',
      accountLabel: 'the test token',
      instanceUrl: process.env.GITLAB_API_URL ?? '',
      oauth: false,
    };
  });

  beforeEach(() => clearProjectPermissionCache());

  it('reads every mapped right as a boolean', async () => {
    const rights = await readPermissions(caller, projectPath);

    expect(rights).toEqual({
      pushCode: true,
      createWiki: true,
      adminWiki: true,
      createPipeline: true,
      createSnippet: expect.any(Boolean),
      createMergeRequestFrom: true,
      forkProject: true,
      removeProject: true,
      archiveProject: true,
      changeNamespace: true,
    });
  });

  it('reads nothing for a project the account cannot see', async () => {
    await expect(
      readPermissions(caller, `${projectPath}-missing-${Date.now()}`),
    ).resolves.toBeNull();
  });

  it('neither narrows the list nor refuses a call of the project owner', async () => {
    const policy = { ...buildPolicy(undefined, {}), scope: { project: projectPath } };

    const listing = await withPermissionLimits(policy, caller);
    const refusal = await runWithCaller(caller, () =>
      permissionRejection('manage_ref', { action: 'create_branch', project_id: projectPath }),
    );

    expect([...listing.deniedActions.keys()]).toEqual([]);
    expect(refusal).toBeNull();
  });
});
