import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData } from '../../setup/testConfig';

const Created = z.looseObject({ id: z.coerce.string(), iid: z.coerce.string() });
const Item = z.looseObject({
  state: z.string(),
  widgets: z.array(z.looseObject({ type: z.string(), description: z.string().nullish() })),
});
const Preview = z.object({
  dry_run: z.literal(true),
  id: z.string(),
  diff: z.string(),
  diff_truncated: z.boolean(),
  description: z.string(),
  note: z.string(),
});
const Saved = z.looseObject({ note: z.string(), descriptionWarning: z.string().optional() });
const RelatedPage = z.object({
  mergeRequests: z.array(
    z.object({
      id: z.string(),
      iid: z.string(),
      title: z.string(),
      state: z.string(),
      draft: z.boolean(),
      reference: z.string().nullable(),
      webUrl: z.string(),
      createdAt: z.string(),
      mergedAt: z.string().nullable(),
      author: z.string().nullable(),
    }),
  ),
  hasMore: z.boolean(),
  endCursor: z.string().nullable(),
});

const TEMPLATE = [
  '## Summary',
  '',
  'Login fails for SSO users.',
  '',
  '## Checklist',
  '',
  '- [ ] Reproduce',
  '- [ ] Fix',
  '',
  '<!-- template: bug v2 -->',
].join('\n');

// The suite creates its own issue in the suite-owned test/ project and deletes it.
describe('work item description edits and related merge requests - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let project: string;
  let group: string;
  let mergeRequestIid: string;
  let issue: { id: string; iid: string };
  const created: string[] = [];

  const manage = (args: Record<string, unknown>) => helper.executeTool('manage_work_item', args);
  const browse = (args: Record<string, unknown>) => helper.executeTool('browse_work_items', args);
  const descriptionOf = async (id: string) => {
    const item = Item.parse(await browse({ action: 'get', id }));
    return item.widgets.find((widget) => widget.type === 'DESCRIPTION')?.description ?? '';
  };

  beforeAll(async () => {
    const data = getTestData();
    if (!data.project?.path_with_namespace?.startsWith('test/') || !data.group?.full_path) {
      throw new Error('These tests require the suite-owned project and group under test/');
    }
    const mergeRequest = data.mergeRequests?.[0] as { iid?: number | string } | undefined;
    if (mergeRequest?.iid === undefined)
      throw new Error('These tests require a test merge request');
    project = data.project.path_with_namespace;
    group = data.group.full_path;
    mergeRequestIid = String(mergeRequest.iid);
    helper = new IntegrationTestHelper();
    await helper.initialize();
    issue = Created.parse(
      await manage({
        action: 'create',
        namespace: project,
        workItemType: 'ISSUE',
        title: 'Description edit and related MR issue',
        description: TEMPLATE,
      }),
    );
    created.push(issue.id);
  });

  afterAll(async () => {
    for (const id of created) await manage({ action: 'delete', id });
  });

  it('previews an edit without changing the description', async () => {
    const preview = Preview.parse(
      await manage({
        action: 'update',
        id: issue.id,
        description_edits: [{ old_text: '- [ ] Reproduce', new_text: '- [x] Reproduce' }],
        dry_run: true,
      }),
    );
    expect(preview.description).toBe(TEMPLATE.replace('- [ ] Reproduce', '- [x] Reproduce'));
    expect(preview.diff).toContain('-- [ ] Reproduce\n+- [x] Reproduce');
    expect(await descriptionOf(issue.id)).toBe(TEMPLATE);
  });

  it('saves one fragment and keeps the rest of the template', async () => {
    const saved = Saved.parse(
      await manage({
        action: 'update',
        id: issue.id,
        description_edits: [{ old_text: '- [ ] Fix', new_text: '- [x] Fix' }],
      }),
    );
    expect(saved.note).toContain('no atomic check');
    expect(saved.descriptionWarning).toBeUndefined();
    expect(await descriptionOf(issue.id)).toBe(TEMPLATE.replace('- [ ] Fix', '- [x] Fix'));
  });

  it('refuses ambiguous, absent and quick action edits and leaves the issue unchanged', async () => {
    const before = await descriptionOf(issue.id);
    await expect(
      manage({
        action: 'update',
        id: issue.id,
        description_edits: [{ old_text: '##', new_text: '#' }],
      }),
    ).rejects.toThrow('occurs 2 times');
    await expect(
      manage({
        action: 'update',
        id: issue.id,
        description_edits: [{ old_text: 'not in the text', new_text: 'x' }],
      }),
    ).rejects.toThrow('was not found in the description');
    await expect(
      manage({
        action: 'update',
        id: issue.id,
        description_edits: [{ old_text: 'SSO users.', new_text: 'SSO users.\n/close' }],
      }),
    ).rejects.toThrow('quick action');
    expect(await descriptionOf(issue.id)).toBe(before);
    expect(Item.parse(await browse({ action: 'get', id: issue.id })).state).toBe('OPEN');
  });

  it('starts with no related merge requests', async () => {
    expect(
      RelatedPage.parse(
        await browse({ action: 'list_related_merge_requests', namespace: project, iid: issue.iid }),
      ),
    ).toEqual({ mergeRequests: [], hasMore: false, endCursor: null });
  });

  it('lists a merge request the issue mentions', async () => {
    await manage({
      action: 'comment',
      id: issue.id,
      body: `Related to !${mergeRequestIid}`,
    });
    const page = RelatedPage.parse(
      await browse({ action: 'list_related_merge_requests', id: issue.id, first: 1 }),
    );
    expect(page.mergeRequests.map((mr) => mr.iid)).toEqual([mergeRequestIid]);
    expect(page.hasMore).toBe(false);
  });

  it('refuses a group epic, which GitLab never relates to merge requests', async () => {
    const epic = Created.parse(
      await manage({
        action: 'create',
        namespace: group,
        workItemType: 'EPIC',
        title: 'Related MR epic',
      }),
    );
    created.push(epic.id);
    await expect(
      browse({ action: 'list_related_merge_requests', namespace: group, iid: epic.iid }),
    ).rejects.toThrow('only to work items of a project');
  });

  it('reports a work item that does not exist as not found', async () => {
    await expect(
      browse({ action: 'list_related_merge_requests', namespace: project, iid: '999999999' }),
    ).rejects.toThrow('not found or not accessible');
  });
});
