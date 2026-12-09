import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData } from '../../setup/testConfig';

const Project = z.object({
  id: z.number(),
  path_with_namespace: z.string(),
  import_status: z.string().nullish(),
});
const Pipeline = z.object({ id: z.number(), project_id: z.number() });
const MergeRequest = z.object({ iid: z.coerce.string(), sha: z.string() });

const Commit = z.object({ id: z.string(), title: z.string() });
const Page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ page: z.number(), next_page: z.number().nullable(), items: z.array(item) });
const Facets = z.object({
  sha: z.string(),
  facets: z.object({
    // The markers are declared so parsing keeps them for the absence checks.
    commits: Page(Commit)
      .extend({
        head_moved: z.literal(true).optional(),
        diff_preparing: z.literal(true).optional(),
      })
      .optional(),
    pipelines: Page(
      z.object({ id: z.number(), project_id: z.number(), sha: z.string(), web_url: z.string() }),
    ).optional(),
    review: z
      .object({
        reviewers: z.object({ items: z.array(z.unknown()), complete: z.boolean() }),
        approvals: z.object({ approved: z.boolean(), approved_by: z.array(z.unknown()) }),
        discussions: z.object({
          resolvable: z.number(),
          resolved: z.number(),
          complete: z.boolean(),
        }),
      })
      .optional(),
  }),
});

// A manual job on API pipelines only: nothing reaches a runner and nothing needs cancelling.
const CI = `fork-job:
  script:
    - echo "fork pipeline"
  rules:
    - if: '$CI_PIPELINE_SOURCE == "api"'
      when: manual
`;

/** GitLab copies a fork's repository in the background; wait until it is usable. */
async function waitForFork(helper: IntegrationTestHelper, id: number): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const project = Project.parse(
      await helper.executeTool('browse_projects', { action: 'get', project_id: String(id) }),
    );
    if (project.import_status === 'finished' || project.import_status === 'none') return;
    if (project.import_status === 'failed') throw new Error(`Fork ${id} failed to import`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Fork ${id} was not ready in time`);
}

/**
 * GitLab creates a new merge request's diff in the background; until prepared_at is set its
 * commit listing can be short. The fixture is ready once GitLab has prepared it.
 */
async function waitForPrepared(
  helper: IntegrationTestHelper,
  projectId: string,
  iid: string,
): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const mr = z.object({ prepared_at: z.string().nullable() }).parse(
      await helper.executeTool('browse_merge_requests', {
        action: 'get',
        project_id: projectId,
        merge_request_iid: iid,
      }),
    );
    if (mr.prepared_at !== null) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Merge request !${iid} was not prepared in time`);
}

// The suite owns a fork of the test/ project, a merge request from it into the test/
// project, and a pipeline in the fork; it closes the merge request and deletes the fork.
describe('browse_merge_requests get facets - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let targetPath: string;
  let targetId: number;
  let fork: z.infer<typeof Project> | undefined;
  let mergeRequest: z.infer<typeof MergeRequest> | undefined;
  let forkPipelineId: number;
  const branch = `mr-context-${randomUUID()}`;

  beforeAll(async () => {
    const project = getTestData().project;
    if (!project?.path_with_namespace.startsWith('test/')) {
      throw new Error('Merge request context tests require a suite-owned project under test/');
    }
    targetPath = project.path_with_namespace;
    targetId = Number(project.id);
    helper = new IntegrationTestHelper();
    await helper.initialize();

    fork = Project.parse(
      await helper.executeTool('manage_project', {
        action: 'fork',
        project_id: targetPath,
        namespace_path: 'test',
        fork_name: branch,
        fork_path: branch,
      }),
    );
    await waitForFork(helper, fork.id);
    const forkId = String(fork.id);

    await helper.executeTool('manage_ref', {
      action: 'create_branch',
      project_id: forkId,
      branch,
      ref: 'main',
    });
    for (const [index, content] of [CI, `${CI}# second commit\n`].entries()) {
      await helper.executeTool('manage_files', {
        action: 'batch',
        project_id: forkId,
        branch,
        commit_message: `Merge request context commit ${index + 1}`,
        overwrite: true,
        files: [{ file_path: '.gitlab-ci.yml', content }],
      });
    }
    forkPipelineId = Pipeline.parse(
      await helper.executeTool('manage_pipeline', {
        action: 'create',
        project_id: forkId,
        ref: branch,
      }),
    ).id;
    mergeRequest = MergeRequest.parse(
      await helper.executeTool('manage_merge_request', {
        action: 'create',
        project_id: forkId,
        source_branch: branch,
        target_branch: 'main',
        target_project_id: String(targetId),
        title: `Merge request context fixture ${branch}`,
      }),
    );
    await helper.executeTool('manage_mr_discussion', {
      action: 'thread',
      project_id: targetPath,
      merge_request_iid: mergeRequest.iid,
      body: 'Open question for the context facet',
    });
    await waitForPrepared(helper, targetPath, mergeRequest.iid);
  }, 180000);

  // Both cleanup steps are attempted; every failure is reported once both have run.
  afterAll(async () => {
    const failures: unknown[] = [];
    if (mergeRequest !== undefined) {
      await helper
        .executeTool('manage_merge_request', {
          action: 'update',
          project_id: targetPath,
          merge_request_iid: mergeRequest.iid,
          state_event: 'close',
        })
        .catch((error: unknown) => failures.push(error));
    }
    if (fork !== undefined) {
      await helper
        .executeTool('manage_project', { action: 'delete', project_id: String(fork.id) })
        .catch((error: unknown) => failures.push(error));
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Cleanup failed');
  }, 60000);

  const getMr = (args: Record<string, unknown>) =>
    helper.executeTool('browse_merge_requests', {
      action: 'get',
      project_id: targetPath,
      merge_request_iid: mergeRequest!.iid,
      ...args,
    });

  // Without include the read is GitLab's merge request alone, with no facets field.
  it('keeps the plain get unchanged', async () => {
    const plain = (await getMr({})) as Record<string, unknown>;
    expect(plain.iid).toBe(Number(mergeRequest!.iid));
    expect(plain).not.toHaveProperty('facets');
  });

  // The MR's own commits page from its head, one per page, and the fork's pipeline keeps the
  // fork's project rather than the target's.
  it("reads the fork MR's commits page by page and its pipeline with the fork's project", async () => {
    const first = Facets.parse(
      await getMr({ include: ['commits', 'pipelines'], commits_per_page: 1 }),
    );
    expect(first.facets.commits).toMatchObject({ page: 1, next_page: 2 });
    expect(first.facets.commits!.items).toHaveLength(1);
    expect(first.facets.commits!.items[0].id).toBe(first.sha);
    expect(first.facets.commits!.items[0].title).toBe('Merge request context commit 2');
    expect(first.facets.commits).not.toHaveProperty('head_moved');
    expect(first.facets.commits).not.toHaveProperty('diff_preparing');

    const forkPipeline = first.facets.pipelines!.items.find((p) => p.id === forkPipelineId);
    expect(forkPipeline).toMatchObject({ project_id: fork!.id, sha: first.sha });
    expect(forkPipeline!.project_id).not.toBe(targetId);

    const second = Facets.parse(
      await getMr({ include: ['commits'], commits_page: 2, commits_per_page: 1 }),
    );
    expect(second.facets.commits!.page).toBe(2);
    expect(second.facets.commits!.items.map((c) => c.title)).toEqual([
      'Merge request context commit 1',
    ]);
  });

  // The review summary counts the open thread as resolvable and unresolved; reviewers and
  // approvals are read, not invented.
  it('summarises reviewers, approvals and discussion counts', async () => {
    const result = Facets.parse(await getMr({ include: ['review'] }));
    expect(result.facets.review).toEqual({
      reviewers: { items: [], complete: true },
      approvals: expect.objectContaining({ approved_by: [] }),
      discussions: { resolvable: 1, resolved: 0, complete: true },
    });
  });
});
