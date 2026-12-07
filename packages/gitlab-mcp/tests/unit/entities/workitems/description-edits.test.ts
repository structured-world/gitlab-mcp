import { print } from 'graphql';
import {
  getWorkitemsReadOnlyToolNames,
  workitemsToolRegistry,
} from '../../../../src/entities/workitems/registry';

const mockRequest = jest.fn();
jest.mock('../../../../src/services/ConnectionManager', () => ({
  ConnectionManager: { getInstance: () => ({ getClient: () => ({ request: mockRequest }) }) },
}));
jest.mock('../../../../src/services/WidgetAvailability', () => ({
  WidgetAvailability: { validateWidgetParams: () => null },
}));

const manage = workitemsToolRegistry.get('manage_work_item')!.handler;
const gid = 'gid://gitlab/WorkItem/19';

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
  '',
].join('\r\n');

const read = (description: string | null, widgets?: unknown[]) => ({
  workItem: { id: gid, widgets: widgets ?? [{ type: 'DESCRIPTION', description }] },
});
// The shape UPDATE_WORK_ITEM selects: the description at the top level, a description
// widget without its text.
const saved = (description: string) => ({
  workItemUpdate: {
    errors: [],
    workItem: { id: gid, iid: '7', description, widgets: [{ type: 'DESCRIPTION' }] },
  },
});
const update = (extra: Record<string, unknown>) => manage({ action: 'update', id: '19', ...extra });
const sentDescription = () =>
  (mockRequest.mock.calls[1][1] as { input: { descriptionWidget?: { description: string } } }).input
    .descriptionWidget?.description;

beforeEach(() => mockRequest.mockReset());

// Only the named fragment changes; template comments, CRLF endings and the final newline
// survive byte for byte, and the result says that GitLab offers no atomic check.
it('replaces one fragment and keeps the rest of a template byte for byte', async () => {
  const expected = TEMPLATE.replace('- [ ] Reproduce', '- [x] Reproduce');
  mockRequest.mockResolvedValueOnce(read(TEMPLATE)).mockResolvedValueOnce(saved(expected));
  const result = (await update({
    description_edits: [{ old_text: '- [ ] Reproduce', new_text: '- [x] Reproduce' }],
  })) as Record<string, unknown>;
  expect(sentDescription()).toBe(expected);
  expect(print(mockRequest.mock.calls[0][0])).toContain('WorkItemDescriptionForEdit');
  expect(mockRequest.mock.calls[0][1]).toEqual({ id: gid });
  expect(result.note).toContain('no atomic check');
  expect(result).not.toHaveProperty('descriptionWarning');
});

// Several edits are located in the original text and applied together.
it('applies several non-overlapping edits in one write', async () => {
  const expected = TEMPLATE.replace('SSO users', 'SAML users').replace('- [ ] Fix', '- [x] Fix');
  mockRequest.mockResolvedValueOnce(read(TEMPLATE)).mockResolvedValueOnce(saved(expected));
  await update({
    description_edits: [
      { old_text: 'SSO users', new_text: 'SAML users' },
      { old_text: '- [ ] Fix', new_text: '- [x] Fix' },
    ],
  });
  expect(sentDescription()).toBe(expected);
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

// A preview reads and diffs but never writes.
it('previews the edited description without saving it', async () => {
  mockRequest.mockResolvedValueOnce(read('Line one\nLine two\n'));
  await expect(
    update({
      description_edits: [{ old_text: 'Line two', new_text: 'Line 2' }],
      dry_run: true,
    }),
  ).resolves.toMatchObject({
    dry_run: true,
    id: '19',
    description: 'Line one\nLine 2\n',
    diff: '--- a/description\n+++ b/description\n@@ -1,2 +1,2 @@\n Line one\n-Line two\n+Line 2\n',
    diff_truncated: false,
  });
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// An empty description is edited like any other text: a fragment must exist in it.
it('treats a null description as empty text', async () => {
  mockRequest.mockResolvedValueOnce(read(null));
  await expect(update({ description_edits: [{ old_text: 'x', new_text: 'y' }] })).rejects.toThrow(
    'edit 0: old_text was not found in the description',
  );
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// Missing, ambiguous and overlapping fragments are refused before anything is written.
it.each([
  [[{ old_text: 'Deploy', new_text: 'Ship' }], 'edit 0: old_text was not found in the description'],
  [[{ old_text: '- [ ]', new_text: '- [x]' }], 'edit 0: old_text occurs 2 times'],
  [
    [
      { old_text: 'Login fails', new_text: 'Sign-in fails' },
      { old_text: 'fails for', new_text: 'breaks for' },
    ],
    'edit 1: old_text overlaps the text edit 0 replaces',
  ],
  [[{ old_text: 'Fix', new_text: 'Fix' }], 'new_text equals old_text'],
])('refuses %j without writing', async (edits, message) => {
  mockRequest.mockResolvedValueOnce(read(TEMPLATE));
  await expect(update({ description_edits: edits })).rejects.toThrow(message);
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// An edit may not add a line GitLab would run as a quick action (/close, /assign ...).
it('refuses an edit that adds a quick action line', async () => {
  mockRequest.mockResolvedValueOnce(read(TEMPLATE));
  await expect(
    update({
      description_edits: [{ old_text: '- [ ] Fix', new_text: '- [ ] Fix\r\n/close' }],
    }),
  ).rejects.toThrow('add a line GitLab would run as a quick action (/close)');
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// A command line already in the description is not new; editing elsewhere keeps it legal.
it('allows edits when the description already holds the same quick action line', async () => {
  const description = 'Steps\n/label ~bug\nMore';
  const expected = 'Steps\n/label ~bug\nMore detail';
  mockRequest.mockResolvedValueOnce(read(description)).mockResolvedValueOnce(saved(expected));
  await update({ description_edits: [{ old_text: 'More', new_text: 'More detail' }] });
  expect(sentDescription()).toBe(expected);
});

// A second copy of an existing command is still one more GitLab would run.
it('refuses an edit that duplicates an existing quick action line', async () => {
  mockRequest.mockResolvedValueOnce(read('Steps\n/label ~bug\nMore'));
  await expect(
    update({ description_edits: [{ old_text: 'More', new_text: '/label ~bug' }] }),
  ).rejects.toThrow('quick action (/label ~bug)');
});

// GitLab validates the description's bytesize against 1 MiB (Issuable::DESCRIPTION_LENGTH_MAX).
it('refuses a result over the 1 MiB description limit', async () => {
  mockRequest.mockResolvedValueOnce(read('seed'));
  await expect(
    update({ description_edits: [{ old_text: 'seed', new_text: 'x'.repeat(1024 * 1024 + 1) }] }),
  ).rejects.toThrow("over GitLab's 1048576-byte limit");
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// GitLab has no compare-and-set for descriptions; a different saved text is reported loudly.
it('reports a concurrent change when GitLab saved a different description', async () => {
  mockRequest
    .mockResolvedValueOnce(read('Alpha'))
    .mockResolvedValueOnce(saved('Alpha and someone else'));
  const result = (await update({
    description_edits: [{ old_text: 'Alpha', new_text: 'Beta' }],
  })) as Record<string, unknown>;
  expect(sentDescription()).toBe('Beta');
  expect(result.descriptionWarning).toContain('another change reached it at the same time');
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

it.each([
  [{ workItem: null }, 'Work item not found or not accessible'],
  [read(null, [{ type: 'NOTES' }]), 'This work item type has no description'],
])('refuses edits when the description cannot be read (%j)', async (response, message) => {
  mockRequest.mockResolvedValueOnce(response);
  await expect(update({ description_edits: [{ old_text: 'a', new_text: 'b' }] })).rejects.toThrow(
    message,
  );
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// Edits combine with other fields in the same single mutation.
it('sends other fields in the same update as the edited description', async () => {
  mockRequest.mockResolvedValueOnce(read('Alpha')).mockResolvedValueOnce(saved('Beta'));
  await update({
    title: 'New title',
    description_edits: [{ old_text: 'Alpha', new_text: 'Beta' }],
  });
  expect(mockRequest.mock.calls[1][1]).toMatchObject({
    input: { id: gid, title: 'New title', descriptionWidget: { description: 'Beta' } },
  });
});

// The full-description path keeps working as before: no read, no note.
it('keeps the complete-description update unchanged', async () => {
  mockRequest.mockResolvedValueOnce(saved('Whole new text'));
  const result = (await update({ description: 'Whole new text' })) as Record<string, unknown>;
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRequest.mock.calls[0][1]).toMatchObject({
    input: { descriptionWidget: { description: 'Whole new text' } },
  });
  expect(result).not.toHaveProperty('note');
});

// Conflicting or incomplete requests are refused by the schema before any GitLab call.
it.each([
  [{ description: 'All', description_edits: [{ old_text: 'a', new_text: 'b' }] }, 'not both'],
  [{ dry_run: true, description: 'All' }, 'dry_run previews description_edits'],
  [
    { dry_run: true, title: 'T', description_edits: [{ old_text: 'a', new_text: 'b' }] },
    'send title without dry_run',
  ],
  [{ description_edits: [{ old_text: '', new_text: 'b' }] }, ''],
  [{ description_edits: [] }, ''],
  [
    { description_edits: Array.from({ length: 101 }, () => ({ old_text: 'a', new_text: 'b' })) },
    '',
  ],
])('rejects %j before GitLab I/O', async (input, message) => {
  await expect(update(input)).rejects.toThrow(message);
  expect(mockRequest).not.toHaveBeenCalled();
});

// Previews and edits are writes of manage_work_item; only browse_work_items is read-only.
it('keeps description edits out of read-only mode and related MRs in it', () => {
  expect(getWorkitemsReadOnlyToolNames()).toEqual(['browse_work_items']);
});
