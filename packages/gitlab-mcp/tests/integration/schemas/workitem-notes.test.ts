import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData } from '../../setup/testConfig';

const Created = z.looseObject({ id: z.coerce.string(), iid: z.coerce.string() });
const Note = z.object({
  work_item_id: z.string(),
  discussion_id: z.string(),
  note_id: z.string(),
  internal: z.boolean(),
  url: z.string().nullable(),
});
const Thread = z.object({
  work_item_id: z.string(),
  discussion_id: z.string(),
  resolved: z.boolean(),
  changed: z.boolean(),
});
const Discussions = z.object({
  discussions: z.array(
    z.object({
      id: z.string(),
      notes: z.object({
        nodes: z.array(z.object({ body: z.string(), internal: z.boolean().nullable() })),
      }),
    }),
  ),
});

// The suite creates its own task and epic in the suite-owned test/ group and deletes them.
describe('manage_work_item notes - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let project: string;
  let group: string;
  const created: string[] = [];
  let task: { id: string; iid: string };
  let epic: { id: string; iid: string };

  const create = async (namespace: string, workItemType: string, title: string) => {
    const item = Created.parse(
      await helper.executeTool('manage_work_item', {
        action: 'create',
        namespace,
        workItemType,
        title,
      }),
    );
    created.push(item.id);
    return item;
  };

  const manage = async (args: Record<string, unknown>) =>
    helper.executeTool('manage_work_item', args);

  const threadsOf = async (namespace: string, iid: string) =>
    Discussions.parse(
      await helper.executeTool('browse_work_items', {
        action: 'list_discussions',
        namespace,
        iid,
        first: 20,
        notes_first: 20,
      }),
    ).discussions;

  beforeAll(async () => {
    const data = getTestData();
    if (!data.project?.path_with_namespace?.startsWith('test/') || !data.group?.full_path) {
      throw new Error('Work item note tests require the suite-owned project and group under test/');
    }
    project = data.project.path_with_namespace;
    group = data.group.full_path;
    helper = new IntegrationTestHelper();
    await helper.initialize();
    task = await create(project, 'TASK', 'Work item notes task');
    epic = await create(group, 'EPIC', 'Work item notes epic');
  });

  afterAll(async () => {
    for (const id of created) await manage({ action: 'delete', id });
  });

  it('comments on a project task and replies to its thread', async () => {
    const comment = Note.parse(
      await manage({ action: 'comment', namespace: project, iid: task.iid, body: 'Task comment' }),
    );
    expect(comment).toMatchObject({ work_item_id: task.id, internal: false });
    expect(comment.note_id).toMatch(/^gid:\/\/gitlab\/Note\/\d+$/);

    const reply = Note.parse(
      await manage({
        action: 'reply',
        id: task.id,
        discussion_id: comment.discussion_id,
        body: 'Task reply',
      }),
    );
    expect(reply.discussion_id).toBe(comment.discussion_id);

    const thread = (await threadsOf(project, task.iid)).find(
      (discussion) => discussion.id === comment.discussion_id,
    );
    expect(thread?.notes.nodes.map((note) => note.body)).toEqual(['Task comment', 'Task reply']);
  });

  it('resolves and reopens a work item thread, and leaves a settled one alone', async () => {
    const comment = Note.parse(
      await manage({ action: 'comment', namespace: project, iid: task.iid, body: 'To resolve' }),
    );
    // A reply turns the single comment into a thread GitLab can resolve.
    await manage({
      action: 'reply',
      namespace: project,
      iid: task.iid,
      discussion_id: comment.discussion_id,
      body: 'Answer',
    });
    const target = {
      namespace: project,
      iid: task.iid,
      discussion_id: comment.discussion_id,
    };
    expect(
      Thread.parse(await manage({ action: 'resolve_thread', ...target, resolved: true })),
    ).toMatchObject({ resolved: true, changed: true });
    expect(
      Thread.parse(await manage({ action: 'resolve_thread', ...target, resolved: true })),
    ).toMatchObject({ resolved: true, changed: false });
    expect(
      Thread.parse(await manage({ action: 'resolve_thread', ...target, resolved: false })),
    ).toMatchObject({ resolved: false, changed: true });
  });

  it('comments on and replies to a group epic', async () => {
    const comment = Note.parse(
      await manage({ action: 'comment', namespace: group, iid: epic.iid, body: 'Epic comment' }),
    );
    expect(comment.work_item_id).toBe(epic.id);
    await manage({
      action: 'reply',
      namespace: group,
      iid: epic.iid,
      discussion_id: comment.discussion_id,
      body: 'Epic reply',
    });
    const thread = (await threadsOf(group, epic.iid)).find(
      (discussion) => discussion.id === comment.discussion_id,
    );
    expect(thread?.notes.nodes.map((note) => note.body)).toEqual(['Epic comment', 'Epic reply']);
  });

  it('refuses a thread of another work item and posts nothing to either', async () => {
    const epicComment = Note.parse(
      await manage({ action: 'comment', id: epic.id, body: 'Epic only thread' }),
    );
    const taskBefore = await threadsOf(project, task.iid);
    const epicBefore = await threadsOf(group, epic.iid);
    await expect(
      manage({
        action: 'reply',
        namespace: project,
        iid: task.iid,
        discussion_id: epicComment.discussion_id,
        body: 'Wrong thread',
      }),
    ).rejects.toThrow('is not a thread of this work item');
    await expect(
      manage({
        action: 'resolve_thread',
        id: task.id,
        discussion_id: epicComment.discussion_id,
        resolved: true,
      }),
    ).rejects.toThrow('is not a thread of this work item');
    expect(await threadsOf(project, task.iid)).toEqual(taskBefore);
    expect(await threadsOf(group, epic.iid)).toEqual(epicBefore);
  });

  it('posts an internal comment and refuses an internal reply to a public thread', async () => {
    const internal = Note.parse(
      await manage({
        action: 'comment',
        namespace: project,
        iid: task.iid,
        body: 'Reporter only',
        internal: true,
      }),
    );
    expect(internal.internal).toBe(true);
    const listed = (await threadsOf(project, task.iid)).find(
      (discussion) => discussion.id === internal.discussion_id,
    );
    expect(listed?.notes.nodes[0]).toMatchObject({ body: 'Reporter only', internal: true });

    // A reply to the internal thread stays internal without being asked.
    const reply = Note.parse(
      await manage({
        action: 'reply',
        id: task.id,
        discussion_id: internal.discussion_id,
        body: 'Still internal',
      }),
    );
    expect(reply.internal).toBe(true);

    const open = Note.parse(await manage({ action: 'comment', id: task.id, body: 'Public' }));
    await expect(
      manage({
        action: 'reply',
        id: task.id,
        discussion_id: open.discussion_id,
        body: 'Meant to be internal',
        internal: true,
      }),
    ).rejects.toThrow('this thread is not internal');
  });

  it('refuses a quick action and leaves the work item as it was', async () => {
    await expect(
      manage({ action: 'comment', id: task.id, body: 'Closing.\n/close' }),
    ).rejects.toThrow('quick action');
    const item = z
      .looseObject({ state: z.string() })
      .parse(await helper.executeTool('browse_work_items', { action: 'get', id: task.id }));
    expect(item.state).toBe('OPEN');
  });
});
