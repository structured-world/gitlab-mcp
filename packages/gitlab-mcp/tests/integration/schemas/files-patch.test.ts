import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import * as fileRead from '../../../src/entities/files/read';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData } from '../../setup/testConfig';

const Content = z.object({ content: z.string(), last_commit_id: z.string() });
const PatchResult = z.object({
  branch: z.string(),
  commit_id: z.string().optional(),
  dry_run: z.literal(true).optional(),
  files: z.array(
    z.object({
      file_path: z.string(),
      replacements: z.array(z.number()),
      diff: z.string(),
      last_commit_id: z.string(),
    }),
  ),
});
const Commit = z.looseObject({ id: z.string(), parent_ids: z.array(z.string()) });

const VALUES = 'chart/values.yaml';
const CHART = 'chart/Chart.yaml';
const NOTES = 'chart/NOTES.txt';

// The suite works on its own branches of the suite-owned test/ project and deletes them.
describe('manage_files patch - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let projectId: string;
  const branch = `files-patch-${randomUUID()}`;
  const seeded: string[] = [];

  const read = async (file: string, ref = branch) =>
    Content.parse(
      await helper.executeTool('browse_files', {
        action: 'content',
        project_id: projectId,
        file_path: file,
        ref,
      }),
    );

  const head = async (ref = branch) =>
    Commit.parse(
      await helper.executeTool('browse_commits', {
        action: 'get',
        project_id: projectId,
        sha: ref,
      }),
    );

  const write = (file: string, content: string, message: string) =>
    helper.executeTool('manage_files', {
      action: 'single',
      project_id: projectId,
      file_path: file,
      branch,
      content,
      commit_message: message,
      overwrite: true,
    });

  const patch = async (args: Record<string, unknown>) =>
    PatchResult.parse(
      await helper.executeTool('manage_files', {
        action: 'patch',
        project_id: projectId,
        branch,
        commit_message: 'Patch chart',
        ...args,
      }),
    );

  beforeAll(async () => {
    const project = getTestData().project;
    if (!project?.path_with_namespace.startsWith('test/')) {
      throw new Error('File patch tests require a suite-owned project under test/');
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
      commit_message: 'Add chart fixture',
      overwrite: true,
      files: [
        { file_path: VALUES, content: 'replicas: 2\ncpu: 500m\r\nmemory: 1Gi\n' },
        { file_path: CHART, content: 'name: app\nversion: 1.0.0' },
        { file_path: NOTES, content: 'notes\n' },
      ],
    });
  });

  afterAll(async () => {
    for (const name of [branch, ...seeded])
      await helper.executeTool('manage_ref', {
        action: 'delete_branch',
        project_id: projectId,
        branch: name,
      });
  });

  it('previews every file without committing', async () => {
    const before = await head();
    const preview = await patch({
      dry_run: true,
      files: [
        { file_path: VALUES, edits: [{ old_text: 'cpu: 500m', new_text: 'cpu: 750m' }] },
        { file_path: CHART, edits: [{ old_text: '1.0.0', new_text: '1.1.0' }] },
      ],
    });
    expect(preview.dry_run).toBe(true);
    expect(preview.files[0].diff).toContain('-cpu: 500m\r\n+cpu: 750m\r');
    expect(preview.files[1].diff).toContain('+version: 1.1.0');
    expect((await head()).id).toBe(before.id);
  });

  it('commits every file in one commit on top of the branch head', async () => {
    const before = await head();
    const values = await read(VALUES);
    const result = await patch({
      files: [
        {
          file_path: VALUES,
          edits: [{ old_text: 'cpu: 500m', new_text: 'cpu: 750m' }],
          expected_last_commit_id: values.last_commit_id,
        },
        { file_path: CHART, edits: [{ old_text: '1.0.0', new_text: '1.1.0' }] },
      ],
    });
    const after = await head();
    expect(after.id).toBe(result.commit_id);
    expect(after.parent_ids).toEqual([before.id]);
    expect(result.files.map((file) => file.last_commit_id)).toEqual([after.id, after.id]);
    // Line endings, the missing final newline and every untouched byte stay as they were.
    expect((await read(VALUES)).content).toBe('replicas: 2\ncpu: 750m\r\nmemory: 1Gi\n');
    expect((await read(CHART)).content).toBe('name: app\nversion: 1.1.0');
  });

  it('writes nothing when one file has an edit that does not apply', async () => {
    const before = await head();
    await expect(
      patch({
        files: [
          { file_path: VALUES, edits: [{ old_text: 'replicas: 2', new_text: 'replicas: 3' }] },
          { file_path: CHART, edits: [{ old_text: 'version: 9', new_text: 'x' }] },
        ],
      }),
    ).rejects.toThrow(`manage_files patch: ${CHART}: edit 0: old_text was not found`);
    expect((await head()).id).toBe(before.id);
    expect((await read(VALUES)).content).toContain('replicas: 2');
  });

  it('keeps a commit to another file that moved the branch between read and write', async () => {
    const original = fileRead.readRepositoryFile;
    let moved = false;
    const spy = jest.spyOn(fileRead, 'readRepositoryFile').mockImplementation(async (...args) => {
      const file = await original(...args);
      if (!moved) {
        moved = true;
        await write(NOTES, 'notes\nconcurrent\n', 'Concurrent notes change');
      }
      return file;
    });
    try {
      await patch({
        files: [
          { file_path: VALUES, edits: [{ old_text: 'replicas: 2', new_text: 'replicas: 3' }] },
          { file_path: CHART, edits: [{ old_text: 'name: app', new_text: 'name: web' }] },
        ],
      });
    } finally {
      spy.mockRestore();
    }
    expect((await read(NOTES)).content).toBe('notes\nconcurrent\n');
    expect((await read(VALUES)).content).toContain('replicas: 3');
    expect((await read(CHART)).content).toContain('name: web');
  });

  it('refuses the whole commit when a patched file changed between read and write', async () => {
    const original = fileRead.readRepositoryFile;
    let moved = false;
    let concurrent: { chart: string; head: string } | undefined;
    // The files are read in parallel: CHART changes only once its own read has returned, so
    // the patch always holds the version from before the concurrent commit. The flag is set
    // first because the read below goes through this spy too.
    const spy = jest.spyOn(fileRead, 'readRepositoryFile').mockImplementation(async (...args) => {
      const file = await original(...args);
      if (!moved && args[1] === CHART) {
        moved = true;
        const chart = `${(await read(CHART)).content}\n# concurrent`;
        await write(CHART, chart, 'Concurrent chart change');
        concurrent = { chart, head: (await head()).id };
      }
      return file;
    });
    const valuesBefore = (await read(VALUES)).content;
    try {
      await expect(
        patch({
          files: [
            { file_path: VALUES, edits: [{ old_text: 'memory: 1Gi', new_text: 'memory: 2Gi' }] },
            { file_path: CHART, edits: [{ old_text: 'name: web', new_text: 'name: api' }] },
          ],
        }),
      ).rejects.toThrow('GitLab refused the commit, so nothing was committed');
    } finally {
      spy.mockRestore();
    }
    // The concurrent commit is still the branch head and nothing of the patch landed anywhere.
    expect(concurrent).toBeDefined();
    expect((await head()).id).toBe(concurrent!.head);
    expect((await read(VALUES)).content).toBe(valuesBefore);
    expect((await read(CHART)).content).toBe(concurrent!.chart);
  });

  it('starts a new branch from start_branch and edits its files there', async () => {
    const release = `${branch}-release`;
    seeded.push(release);
    const base = await head();
    await patch({
      branch: release,
      start_branch: branch,
      files: [{ file_path: CHART, edits: [{ old_text: 'name: web', new_text: 'name: rel' }] }],
    });
    expect((await head(release)).parent_ids).toEqual([base.id]);
    expect((await read(CHART, release)).content).toContain('name: rel');
    expect((await read(CHART)).content).toContain('name: web');
  });

  it('edits an existing branch where the commit applies when start_branch names another', async () => {
    const result = await helper.executeTool('manage_files', {
      action: 'edit',
      project_id: projectId,
      file_path: VALUES,
      branch,
      start_branch: 'main',
      commit_message: 'Edit on the existing branch',
      edits: [{ old_text: 'memory: 1Gi', new_text: 'memory: 4Gi' }],
    });
    expect(result).toMatchObject({ branch });
    expect((await read(VALUES)).content).toContain('memory: 4Gi');
  });

  it('starts a new branch of full contents from start_sha', async () => {
    const fromSha = `${branch}-sha`;
    seeded.push(fromSha);
    const base = await head();
    await helper.executeTool('manage_files', {
      action: 'batch',
      project_id: projectId,
      branch: fromSha,
      start_sha: base.id,
      commit_message: 'Batch from a commit',
      overwrite: true,
      files: [
        { file_path: NOTES, content: 'from sha\n' },
        { file_path: 'chart/NEW.txt', content: 'new\n' },
      ],
    });
    expect((await head(fromSha)).parent_ids).toEqual([base.id]);
    expect((await read(NOTES, fromSha)).content).toBe('from sha\n');
    expect((await read('chart/NEW.txt', fromSha)).content).toBe('new\n');
  });
});
