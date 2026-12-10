import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { tierSatisfies } from '../../setup/tierGate';

const Created = z.object({
  id: z.number(),
  path_with_namespace: z.string(),
  validation: z.object({ path: z.string() }),
  provisioning: z.object({
    state: z.enum(['ready', 'importing', 'failed']),
    import_status: z.string().optional(),
  }),
});
const ImportState = z.object({ import_status: z.string() });

/** A template is imported in the background; wait until GitLab finishes or fails it. */
async function waitForImport(helper: IntegrationTestHelper, id: number): Promise<string> {
  for (let attempt = 0; attempt < 120; attempt++) {
    const project = ImportState.parse(
      await helper.executeTool('browse_projects', { action: 'get', project_id: String(id) }),
    );
    if (project.import_status === 'finished' || project.import_status === 'failed')
      return project.import_status;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Project ${id} was not imported in time`);
}

// The suite owns the projects it creates, under run-unique paths in the test group, and
// deletes them afterwards; it needs no other fixture, so it runs alone as well.
describe('manage_project create from templates - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  const namespace = 'test';
  const destinations: string[] = [];
  const run = randomUUID().slice(0, 8);

  // The destination is recorded before the create: a create that fails after GitLab made the
  // project (an import that never started) must still be cleaned up.
  const create = async (args: { path: string } & Record<string, unknown>) => {
    destinations.push(`${namespace}/${args.path}`);
    return Created.parse(
      await helper.executeTool('manage_project', { action: 'create', namespace, ...args }),
    );
  };

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initialize();
  }, 60000);

  // Every recorded destination is deleted; one GitLab never created is already gone. Every
  // other failure is reported once all deletions have run.
  afterAll(async () => {
    const failures: unknown[] = [];
    for (const projectPath of destinations) {
      await helper
        .executeTool('manage_project', { action: 'delete', project_id: projectPath })
        .catch((error: unknown) => {
          if (!String(error).includes('404')) failures.push(error);
        });
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Cleanup failed');
  }, 120000);

  // A blank project keeps working as before, at the explicit path; the same path again is
  // refused before anything is created.
  it('creates a blank project at an explicit path and refuses the path when taken', async () => {
    const path = `blank-${run}`;
    const project = await create({ name: `Blank ${run}`, path });

    expect(project.path_with_namespace).toBe(`${namespace}/${path}`);
    expect(project.provisioning).toEqual({ state: 'ready' });

    await expect(
      helper.executeTool('manage_project', {
        action: 'create',
        namespace,
        name: `Again ${run}`,
        path,
      }),
    ).rejects.toThrow(`Project '${namespace}/${path}' already exists (ID: ${project.id}).`);
  });

  // A built-in template is imported in the background: the create reports it in progress
  // (or already done), and GitLab then finishes the import.
  it('creates a project from a built-in template and reports its import', async () => {
    const project = await create({
      name: `Express ${run}`,
      path: `express-${run}`,
      template_name: 'express',
    });

    expect(['importing', 'ready']).toContain(project.provisioning.state);
    expect(await waitForImport(helper, project.id)).toBe('finished');
  }, 180000);

  // A template GitLab does not know is its refusal, with its reason; nothing is created.
  it('reports an unknown built-in template with GitLab reason', async () => {
    await expect(
      helper.executeTool('manage_project', {
        action: 'create',
        namespace,
        name: `Unknown ${run}`,
        template_name: `no-such-template-${run}`,
      }),
    ).rejects.toThrow('is unknown or invalid');
  });

  // A custom template the caller cannot use is refused, never created blank: by GitLab with its
  // reason on Premium and Ultimate, and before any request on Free, where GitLab would ignore it.
  it('refuses an unusable custom template', async () => {
    await expect(
      helper.executeTool('manage_project', {
        action: 'create',
        namespace,
        name: `Custom ${run}`,
        template_project_id: 2147483647,
      }),
    ).rejects.toThrow(
      tierSatisfies('premium')
        ? 'is unknown or invalid'
        : 'Custom project templates need GitLab Premium or Ultimate',
    );
  });
});
