import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData } from '../../setup/testConfig';

const Pipeline = z.object({ id: z.coerce.string(), status: z.string() });
const Artifact = z.object({
  file_type: z.string(),
  filename: z.string().nullable(),
  size: z.number().nullable(),
  read_with: z.enum(['report_type', 'artifact_path']).nullable(),
});
const Inventory = z.object({
  jobs: z.array(z.object({ job_id: z.string(), name: z.string(), artifacts: z.array(Artifact) })),
  jobs_listed: z.number(),
  next_page: z.number().nullable(),
  downstream: z
    .array(
      z.object({
        bridge: z.object({ job_id: z.string(), name: z.string() }),
        project_id: z.string(),
        pipeline_id: z.string(),
      }),
    )
    .optional(),
  downstream_complete: z.boolean().optional(),
});
const Window = z.object({ text: z.string() });
// Leaves room for the reads and cleanup within the 10-minute test limit.
const PIPELINE_WAIT_MS = 6 * 60_000;

const NOTES = 'hello inventory\n';
const CHILD = 'from the child pipeline\n';
const CI = String.raw`build:
  stage: test
  script:
    - mkdir -p out && printf 'hello inventory\n' > out/notes.txt
    - printf '<testsuite name="inventory"><testcase name="ok"/></testsuite>\n' > junit.xml
  artifacts:
    paths: [out/notes.txt]
    reports:
      junit: junit.xml
  rules:
    - if: '$CI_PIPELINE_SOURCE == "api"'
child:
  stage: deploy
  trigger:
    include:
      - local: child.yml
    strategy: depend
  rules:
    - if: '$CI_PIPELINE_SOURCE == "api"'
`;
const CHILD_CI = String.raw`child-job:
  script:
    - printf 'from the child pipeline\n' > child.txt
  artifacts:
    paths: [child.txt]
`;

// The suite works on its own branch of the test/ project and deletes it afterwards.
describe('pipeline artifact inventory - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let projectId: string;
  const branch = `artifact-inventory-${randomUUID()}`;

  beforeAll(async () => {
    const project = getTestData().project;
    if (!project?.path_with_namespace.startsWith('test/')) {
      throw new Error('Artifact inventory tests require a suite-owned project under test/');
    }
    projectId = project.path_with_namespace;
    helper = new IntegrationTestHelper();
    await helper.initialize();
    await helper.executeTool('manage_ref', {
      action: 'create_branch',
      project_id: projectId,
      branch,
      ref: 'main',
    });
    await helper.executeTool('manage_files', {
      action: 'batch',
      project_id: projectId,
      branch,
      commit_message: 'Prepare artifact inventory fixture',
      overwrite: true,
      files: [
        { file_path: '.gitlab-ci.yml', content: CI },
        { file_path: 'child.yml', content: CHILD_CI },
      ],
    });
  });

  afterAll(async () => {
    await helper.executeTool('manage_ref', {
      action: 'delete_branch',
      project_id: projectId,
      branch,
    });
  });

  // The inventory names each artifact and how to read it: the run selects an archive file
  // and the JUnit report from it, then follows the child pipeline it lists to its artifacts.
  it('selects artifact_file reads from the inventory, downstream included', async () => {
    const deadline = Date.now() + PIPELINE_WAIT_MS;
    let pipelineId: string | undefined;
    let finished = false;
    try {
      pipelineId = Pipeline.parse(
        await helper.executeTool('manage_pipeline', {
          action: 'create',
          project_id: projectId,
          ref: branch,
        }),
      ).id;
      while (Date.now() < deadline && !finished) {
        const pipeline = Pipeline.parse(
          await helper.executeTool('browse_pipelines', {
            action: 'get',
            project_id: projectId,
            pipeline_id: pipelineId,
          }),
        );
        if (['failed', 'canceled', 'skipped'].includes(pipeline.status))
          throw new Error(`Inventory fixture ended with status ${pipeline.status}`);
        finished = pipeline.status === 'success';
        if (!finished) await delay(2000);
      }
      if (!finished)
        throw new Error(`Inventory fixture did not finish within ${PIPELINE_WAIT_MS / 1000} s`);

      const inventory = Inventory.parse(
        await helper.executeTool('browse_pipelines', {
          action: 'artifacts',
          project_id: projectId,
          pipeline_id: pipelineId,
          downstream_targets: true,
        }),
      );
      expect(inventory.next_page).toBeNull();
      const build = inventory.jobs.find((job) => job.name === 'build');
      if (!build) throw new Error('The build job is missing from the inventory');
      const byType = new Map(build.artifacts.map((artifact) => [artifact.file_type, artifact]));
      expect(byType.get('archive')?.read_with).toBe('artifact_path');
      expect(byType.get('junit')?.read_with).toBe('report_type');
      // The job log is read with logs, not listed as an artifact.
      expect(byType.has('trace')).toBe(false);

      const read = (target: Record<string, unknown>) =>
        helper.executeTool('browse_pipelines', { action: 'artifact_file', ...target });
      // An archive entry is read by a path inside it; the report by its type.
      const notes = Window.parse(
        await read({ project_id: projectId, job_id: build.job_id, artifact_path: 'out/notes.txt' }),
      );
      expect(notes.text).toBe(NOTES);
      const report = Window.parse(
        await read({ project_id: projectId, job_id: build.job_id, report_type: 'junit' }),
      );
      expect(report.text).toContain('<testsuite name="inventory">');

      // The child pipeline is named by project and pipeline, enough for its own inventory.
      expect(inventory.downstream_complete).toBe(true);
      expect(inventory.downstream).toHaveLength(1);
      const [target] = inventory.downstream ?? [];
      expect(target.bridge.name).toBe('child');
      const child = Inventory.parse(
        await helper.executeTool('browse_pipelines', {
          action: 'artifacts',
          project_id: target.project_id,
          pipeline_id: target.pipeline_id,
        }),
      );
      const childJob = child.jobs.find((job) => job.name === 'child-job');
      if (!childJob) throw new Error('The child job is missing from the child inventory');
      expect(childJob.artifacts.map((artifact) => artifact.read_with)).toContain('artifact_path');
      const childFile = Window.parse(
        await read({
          project_id: target.project_id,
          job_id: childJob.job_id,
          artifact_path: 'child.txt',
        }),
      );
      expect(childFile.text).toBe(CHILD);
    } finally {
      if (pipelineId !== undefined && !finished) {
        await helper.executeTool('manage_pipeline', {
          action: 'cancel',
          project_id: projectId,
          pipeline_id: pipelineId,
        });
      }
    }
  });
});
