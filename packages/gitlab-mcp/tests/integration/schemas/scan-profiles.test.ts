import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData } from '../../setup/testConfig';
import { describeIfTier } from '../../setup/tierGate';

const Profile = z.object({ id: z.string().nullable(), name: z.string(), scan_type: z.string() });
const Attached = z.object({
  project: z.object({ id: z.string(), path: z.string() }),
  profile: Profile,
  changed: z.boolean(),
  kept: z.array(Profile),
  profiles: z.array(Profile),
});

// Attaches a default profile to the suite-owned project under test/, which teardown deletes.
describeIfTier('ultimate', 'manage_scan_profile - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let project: string;

  beforeAll(async () => {
    const data = getTestData();
    if (!data.project?.path_with_namespace?.startsWith('test/')) {
      throw new Error('Scan profile tests require the suite-owned project under test/');
    }
    project = data.project.path_with_namespace;
    helper = new IntegrationTestHelper();
    await helper.initialize();
  });

  const attach = async (args: Record<string, unknown>) =>
    Attached.parse(
      await helper.executeTool('manage_scan_profile', {
        action: 'attach',
        project_id: project,
        ...args,
      }),
    );

  it("attaches GitLab's default profile and reports it from the project", async () => {
    const result = await attach({ scan_type: 'secret_detection' });
    expect(result.project.path).toBe(project);
    expect(result.profile.scan_type).toBe('secret_detection');
    expect(result.changed).toBe(true);
    expect(result.profiles.some((p) => p.scan_type === 'secret_detection')).toBe(true);
  });

  it('changes nothing when the profile is already attached', async () => {
    const result = await attach({ scan_type: 'secret_detection' });
    expect(result.changed).toBe(false);
    expect(result.profiles.filter((p) => p.scan_type === 'secret_detection')).toHaveLength(1);
  });

  it('replaces nothing when the project has no other profile of the type', async () => {
    const result = await attach({ scan_type: 'secret_detection', replace_existing: true });
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual([]);
  });
});
