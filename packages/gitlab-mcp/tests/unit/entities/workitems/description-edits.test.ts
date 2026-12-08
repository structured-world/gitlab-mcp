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
// GitLab 16.7+ finds quick actions in top-level Markdown paragraphs only.
jest.mock('../../../../src/entities/instance-version', () => ({
  ...jest.requireActual('../../../../src/entities/instance-version'),
  currentInstance: () => ({ version: '19.6.1', tier: null }),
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

// Description edits have no replace_all, so an ambiguous fragment is never told to use it.
it('asks only for more surrounding text when a fragment is ambiguous', async () => {
  mockRequest.mockResolvedValueOnce(read(TEMPLATE));
  const refused = update({ description_edits: [{ old_text: '- [ ]', new_text: '- [x]' }] });
  await expect(refused).rejects.toThrow(
    'edit 0: old_text occurs 2 times; add surrounding text to make it unique',
  );
  await expect(refused).rejects.not.toThrow('replace_all');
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

// GitLab skips only commands its own extractor finds in the old description; a command that
// was inert there (in a fence or an HTML block) runs once an edit takes its wrapper away.
it.each([
  ['a fence after an HTML comment', '<!-- template -->\n\n```\n/close\n```\n', '```\n/close\n```'],
  ['an HTML block', 'Steps\n\n<div>\n/close\n</div>\n', '<div>\n/close\n</div>'],
  ['strong emphasis', 'Steps\n\n**note\n/close\nend**\n', '**note\n/close\nend**'],
  [
    'front matter closed before U+2028',
    `---\n/close\n---${String.fromCharCode(0x2028)}tail\n`,
    `---\n/close\n---${String.fromCharCode(0x2028)}tail\n`,
  ],
])('refuses unwrapping a command from %s', async (_case, description, wrapped) => {
  mockRequest.mockResolvedValueOnce(read(description));
  await expect(
    update({ description_edits: [{ old_text: wrapped, new_text: '/close' }] }),
  ).rejects.toThrow('add a line GitLab would run as a quick action (/close)');
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// A command line GitLab cannot run, left where it is, does not block edits elsewhere: one in
// a template's HTML comment, or a path after an HTML block that has ended.
it.each([
  ['an HTML comment', '<!--\n/label ~bug\n-->\n\n- [ ] Fix\n', '- [ ] Fix', '- [x] Fix'],
  [
    'a closed HTML block',
    '<details>\n<summary>Log</summary>\n\nsee\n</details>\n\n/var/log/app.log\n\nText\n',
    'Text',
    'More text',
  ],
])('allows an edit beside a command line in %s', async (_case, description, from, to) => {
  const expected = description.replace(from, to);
  mockRequest.mockResolvedValueOnce(read(description)).mockResolvedValueOnce(saved(expected));
  await update({ description_edits: [{ old_text: from, new_text: to }] });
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

// GitLab's quick action pass deletes every CR and strips trailing whitespace before saving
// (Gitlab::QuickActions::Extractor#perform_regex); that text is the edited one, not a change.
it('accepts the edited description as GitLab normalises it on save', async () => {
  const expected = TEMPLATE.replace('- [ ] Fix', '- [x] Fix');
  const stored = expected.replaceAll('\r', '').replace(/\n+$/, '');
  mockRequest.mockResolvedValueOnce(read(TEMPLATE)).mockResolvedValueOnce(saved(stored));
  const result = (await update({
    description_edits: [{ old_text: '- [ ] Fix', new_text: '- [x] Fix' }],
  })) as Record<string, unknown>;
  expect(sentDescription()).toBe(expected);
  expect(result).not.toHaveProperty('descriptionWarning');
});

// Any other saved text is reported and never written again. Its cause is not asserted: a
// concurrent change produces it, and so does GitLab removing a quick action line on save.
it('reports a saved description that differs from the edited one', async () => {
  mockRequest
    .mockResolvedValueOnce(read('Alpha'))
    .mockResolvedValueOnce(saved('Alpha and someone else'));
  const result = (await update({
    description_edits: [{ old_text: 'Alpha', new_text: 'Beta' }],
  })) as Record<string, unknown>;
  expect(sentDescription()).toBe('Beta');
  expect(result.descriptionWarning).toBe(
    'GitLab saved a description that differs from the edited one, either through its own processing or a change saved at the same time; read the work item and check its description.',
  );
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

// A link added in the same update has its own outcomes; each keeps the edit's note and its
// saved-text check, so the agent never loses them to the link result.
it.each([
  ['the link is refused', { workItemAddLinkedItems: { errors: ['Target not found'] } }],
  [
    'the link is added',
    { workItemAddLinkedItems: { errors: [], workItem: { id: gid, iid: '7', widgets: [] } } },
  ],
  ['the link returns nothing', { workItemAddLinkedItems: { errors: [] } }],
  ['the link request fails', new Error('network down')],
])('keeps the edit notice when %s', async (_case, linkResult) => {
  mockRequest.mockResolvedValueOnce(read('Alpha')).mockResolvedValueOnce(saved('Changed'));
  if (linkResult instanceof Error) mockRequest.mockRejectedValueOnce(linkResult);
  else mockRequest.mockResolvedValueOnce(linkResult);
  const result = (await update({
    description_edits: [{ old_text: 'Alpha', new_text: 'Beta' }],
    linkType: 'RELATED',
    targetId: '20',
  })) as Record<string, unknown>;
  expect(mockRequest).toHaveBeenCalledTimes(3);
  expect(result.note).toContain('no atomic check');
  expect(result.descriptionWarning).toBe(
    'GitLab saved a description that differs from the edited one, either through its own processing or a change saved at the same time; read the work item and check its description.',
  );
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
  // A preview flag GitLab-style strings cannot read is refused, never taken as false: a
  // misspelt dry_run must not save.
  [{ dry_run: 'true ', description_edits: [{ old_text: 'a', new_text: 'b' }] }, ''],
  [{ dry_run: 'yes', description_edits: [{ old_text: 'a', new_text: 'b' }] }, ''],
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
