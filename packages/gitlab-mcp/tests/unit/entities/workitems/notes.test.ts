import { print, type DocumentNode } from 'graphql';
import { workitemsToolRegistry } from '../../../../src/entities/workitems/registry';
import { quickActionLine } from '../../../../src/entities/workitems/quick-actions';
import { GraphQLResponseError } from '../../../../src/graphql/client';

const mockRequest = jest.fn();
const mockUnsupported = new Set<string>();
let mockVersion: string | undefined;
jest.mock('../../../../src/services/ConnectionManager', () => ({
  ConnectionManager: { getInstance: () => ({ getClient: () => ({ request: mockRequest }) }) },
}));
jest.mock('../../../../src/entities/instance-version', () => ({
  graphqlSupports: (type: string, field?: string) => !mockUnsupported.has(`${type}.${field}`),
  currentInstance: () => (mockVersion ? { version: mockVersion, tier: null } : undefined),
}));

const manage = workitemsToolRegistry.get('manage_work_item')!.handler;
const ITEM = 'gid://gitlab/WorkItem/19';
const THREAD = 'gid://gitlab/Discussion/abc';
const lookup = { namespace: 'test/project', iid: '7' };

type Permissions = { createNote?: boolean; markNoteAsInternal?: boolean };
const target = (userPermissions: Permissions = { createNote: true, markNoteAsInternal: true }) => ({
  id: ITEM,
  userPermissions,
  widgets: [{ type: 'NOTES' }],
});
const thread = (id: string, first: { system?: boolean; internal?: boolean } = {}, state = {}) => ({
  id,
  resolvable: true,
  resolved: false,
  notes: { nodes: [{ system: false, internal: false, ...first }] },
  ...state,
});
const threads = (nodes: unknown[], endCursor: string | null = null) => ({
  item: {
    widgets: [
      { type: 'DESCRIPTION' },
      { type: 'NOTES', discussions: { nodes, pageInfo: { hasNextPage: !!endCursor, endCursor } } },
    ],
  },
});
/** The work item as a reply or a resolution reads it: with its first page of threads. */
const withThreads = (
  nodes: unknown[],
  endCursor: string | null = null,
  permissions?: Permissions,
) => ({
  container: { item: { ...target(permissions), widgets: threads(nodes, endCursor).item.widgets } },
});
const created = (note: Record<string, unknown> = {}) => ({
  createNote: {
    errors: [],
    note: {
      id: 'gid://gitlab/Note/5',
      internal: false,
      url: 'https://gitlab.example.com/test/project/-/work_items/7#note_5',
      discussion: { id: THREAD },
      ...note,
    },
  },
});

/** Answer each request by its operation, in the order given for repeated operations. */
function route(answers: Record<string, unknown[]>): void {
  mockRequest.mockImplementation((document: DocumentNode) => {
    const text = print(document);
    const name = Object.keys(answers).find((operation) => text.includes(`${operation}`));
    const queue = name ? answers[name] : undefined;
    if (!queue?.length) throw new Error(`unexpected request: ${text.slice(0, 80)}`);
    const answer = queue.shift();
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
}

/** Variables of the requests sent for an operation. */
function sent(operation: string): Array<Record<string, unknown>> {
  return mockRequest.mock.calls
    .filter(([document]) => print(document as DocumentNode).includes(operation))
    .map(([, variables]) => variables as Record<string, unknown>);
}

beforeEach(() => {
  mockRequest.mockReset();
  mockUnsupported.clear();
  mockVersion = '19.6.1';
});

describe('manage_work_item comment', () => {
  it('posts a comment on the work item named by namespace and IID and returns its IDs', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [created()],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Looks good' })).resolves.toEqual({
      work_item_id: '19',
      discussion_id: THREAD,
      note_id: 'gid://gitlab/Note/5',
      internal: false,
      url: 'https://gitlab.example.com/test/project/-/work_items/7#note_5',
    });
    expect(sent('WorkItemNoteTargetByIid')[0]).toMatchObject({
      namespacePath: 'test/project',
      iid: '7',
    });
    // No internal flag is sent unless asked for, so GitLab applies its own default.
    expect(sent('CreateWorkItemNote')[0]).toEqual({
      input: { noteableId: ITEM, body: 'Looks good' },
    });
  });

  it('posts an internal comment by global ID when the author may mark it internal', async () => {
    route({
      WorkItemNoteTargetById: [{ item: target() }],
      CreateWorkItemNote: [created({ internal: true })],
    });
    await expect(
      manage({ action: 'comment', id: '19', body: 'Reporter only', internal: true }),
    ).resolves.toMatchObject({ internal: true });
    expect(sent('WorkItemNoteTargetById')[0]).toMatchObject({ id: ITEM });
    expect(sent('CreateWorkItemNote')[0]).toEqual({
      input: { noteableId: ITEM, body: 'Reporter only', internal: true },
    });
  });

  // GitLab would post a requested internal note publicly for an author who may not mark it.
  it.each([
    [{ createNote: true, markNoteAsInternal: false }, 'need at least the Reporter role'],
    [{ createNote: true }, 'cannot tell whether you may post internal notes'],
  ])('refuses an internal comment it cannot keep internal (%j)', async (permissions, error) => {
    route({ WorkItemNoteTargetByIid: [{ container: { item: target(permissions) } }] });
    await expect(
      manage({ action: 'comment', ...lookup, body: 'Secret', internal: true }),
    ).rejects.toThrow(error);
    expect(sent('CreateWorkItemNote')).toHaveLength(0);
  });

  it('refuses a comment the author may not post, telling it apart from a missing item', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target({ createNote: false }) } }],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'You do not have permission to comment on this work item',
    );
    route({ WorkItemNoteTargetByIid: [{ container: { item: null } }] });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'Work item not found or not accessible',
    );
    route({
      WorkItemNoteTargetByIid: [{ container: { item: { ...target(), widgets: [] } } }],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'does not have a notes widget',
    );
    expect(sent('CreateWorkItemNote')).toHaveLength(0);
  });

  // Older schemas lack the permission fields; GitLab still refuses a public note it forbids.
  it('posts a public comment when the schema has no note permissions', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target({}) } }],
      CreateWorkItemNote: [created()],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).resolves.toMatchObject({
      note_id: 'gid://gitlab/Note/5',
    });
  });

  it('finds the work item through the project collection on GitLab without Namespace.workItem', async () => {
    mockUnsupported.add('Namespace.workItem');
    route({
      WorkItemNoteTargetByCollection: [{ container: { items: { nodes: [target()] } } }],
      CreateWorkItemNote: [created()],
    });
    await manage({ action: 'comment', ...lookup, body: 'Hi' });
    const [document] = mockRequest.mock.calls[0];
    expect(print(document as DocumentNode)).toContain(
      'container: project(fullPath: $namespacePath)',
    );
    expect(sent('CreateWorkItemNote')[0]).toMatchObject({ input: { noteableId: ITEM } });
  });

  it('refuses text GitLab would run as a quick action, before any request', async () => {
    await expect(manage({ action: 'comment', ...lookup, body: 'Done.\n/close' })).rejects.toThrow(
      'GitLab would run as a quick action (/close)',
    );
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // GitLab before 16.7 runs a command inside a ~~~ block; an unknown version may be one.
  it.each([
    ['16.6.0', true],
    [undefined, true],
    ['16.7.0', false],
  ])('judges a ~~~ block by the instance version (%s)', async (version, refused) => {
    mockVersion = version;
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [created()],
    });
    const result = manage({ action: 'comment', ...lookup, body: '~~~\n/close\n~~~' });
    if (refused) await expect(result).rejects.toThrow('quick action (/close)');
    else await expect(result).resolves.toMatchObject({ note_id: 'gid://gitlab/Note/5' });
  });

  it.each([
    ['', 'empty body'],
    ['x'.repeat(1_000_001), 'body over the GitLab limit'],
  ])('rejects an invalid body (%#: %s) before any request', async (body) => {
    await expect(manage({ action: 'comment', ...lookup, body })).rejects.toThrow();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects a note without a complete work item lookup before any request', async () => {
    await expect(
      manage({ action: 'comment', namespace: 'test/project', body: 'x' }),
    ).rejects.toThrow("Either 'id' (global ID) or both 'namespace' and 'iid'");
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('reports GitLab refusing the note', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [{ createNote: { errors: ['Note is too long'], note: null } }],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'GitLab refused the note: Note is too long',
    );
  });

  // An answer without the note and without errors does not prove that nothing was posted.
  it.each([[{ createNote: { errors: [], note: null } }], [{ createNote: null }]])(
    'marks an answer without the note as unconfirmed (%j)',
    async (answer) => {
      route({
        WorkItemNoteTargetByIid: [{ container: { item: target() } }],
        CreateWorkItemNote: [answer],
      });
      await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
        'GitLab did not confirm whether the note was posted',
      );
    },
  );

  // GitLab saves the note before it resolves the selected fields, so an error raised while
  // resolving them comes with the note already posted.
  it('reports the note when GitLab posts it and then fails on a selected field', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [
        new GraphQLResponseError(['Internal error resolving url'], {
          createNote: { errors: [], note: { ...created().createNote.note, url: null } },
        }),
      ],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).resolves.toMatchObject({
      note_id: 'gid://gitlab/Note/5',
      url: null,
    });
  });

  it('marks an error raised while GitLab ran the mutation as unconfirmed', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [
        new GraphQLResponseError(['Internal server error'], { createNote: null }),
      ],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'GitLab did not confirm whether the note was posted (GraphQL errors: Internal server error)',
    );
  });

  // A lost answer may still have posted the note: one attempt, and the caller checks first.
  it('does not retry a post whose outcome is unknown and says how to check', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [new Error('GraphQL request failed: 502 Bad Gateway')],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'GitLab did not confirm whether the note was posted (GraphQL request failed: 502 Bad Gateway). Check browse_work_items list_discussions',
    );
    expect(sent('CreateWorkItemNote')).toHaveLength(1);
  });

  // GitLab answers a request it did not run (invalid, over a limit) with errors and no data.
  it.each([
    [
      new GraphQLResponseError(['Field createNote is missing an argument'], undefined),
      'GraphQL errors: Field createNote is missing an argument',
    ],
    [new GraphQLResponseError(['Query has complexity of 300'], null), 'complexity of 300'],
    [new Error('GraphQL request failed: 403 Forbidden'), 'GraphQL request failed: 403 Forbidden'],
  ])('passes on a definite refusal as it is (%#)', async (error, message) => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [error],
    });
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(message);
  });

  it('marks a non-Error failure of the post as unconfirmed', async () => {
    route({
      WorkItemNoteTargetByIid: [{ container: { item: target() } }],
      CreateWorkItemNote: [],
    });
    mockRequest.mockImplementationOnce(() => Promise.resolve({ container: { item: target() } }));
    mockRequest.mockImplementationOnce(() => Promise.reject('socket hang up'));
    await expect(manage({ action: 'comment', ...lookup, body: 'Hi' })).rejects.toThrow(
      'GitLab did not confirm whether the note was posted (socket hang up)',
    );
  });
});

describe('quickActionLine', () => {
  // JavaScript treats these as line terminators; GitLab's Ruby and Markdown parsers do not.
  const LINE_SEPARATOR = String.fromCharCode(0x2028);
  const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

  // GitLab 16.7+ runs a command only in a top-level Markdown paragraph.
  describe('with Markdown parsing', () => {
    it.each([
      ['/assign @me', '/assign @me'],
      ['Text\r\n/label ~bug\r\n', '/label ~bug'],
      ['```\n/close\n```\n/reopen', '/reopen'],
      ['~~~~\n```\n/close\n~~~~\n/due today', '/due today'],
      // Text after a closing fence keeps the block open, so the next fence closes it.
      ['~~~\ncode\n~~~ trailing\n~~~\n/close', '/close'],
      ['```\n```text\n```\n/close', '/close'],
      // A backtick fence cannot carry a backtick in its info string: this is a paragraph.
      ['```not`valid\n/close', '/close'],
      // An indented fence may belong to a list item that the next line ends.
      ['- item\n  ```\n/close\n  ```', '/close'],
      // HTML and >>> quotes can hold a fence-looking line without opening a fence.
      ['<!--\n\n```\n-->\n/close', '/close'],
      ['>>>\n```\n>>>\n/close', '/close'],
      // An open tag alone on a line may start an HTML block, so later fences are not trusted.
      ['<span class="x">\n```\n/close\n```', '/close'],
      // GitLab deletes every CR before parsing, so this line opens no fence.
      ['x\r~~~\n/close', '/close'],
      ['Text\r\n/close', '/close'],
      // U+2028 is an ordinary character of the info string, so the first line opens a fence.
      ['```' + LINE_SEPARATOR + 'x\nfoo\n```\n/stop\n```', '/stop'],
    ])('finds the command line in %j', (body, line) => {
      expect(quickActionLine(body, ['markdown'])).toBe(line);
    });

    it.each([
      'Plain text',
      '  /close is indented',
      '> /close in a quote',
      'see /usr/bin',
      '/ alone',
      '/123',
      '```sh\n/usr/bin/env node\n```',
      '```\n/close never closed',
      '~~~\n/close\n~~~',
      '```\n/close\n   ```  \t',
      // An autolink is no HTML block, and a fence before an HTML block stays a fence.
      '<https://example.com>\n\n```sh\n/usr/bin/env node\n```',
      '< not a tag\n```\n/close\n```',
      '```\n/close\n```\n<div>',
    ])('allows %j', (body) => {
      expect(quickActionLine(body, ['markdown'])).toBeUndefined();
    });
  });

  // GitLab before 16.7 skips only closed ``` blocks, inline code, HTML blocks and >>> quotes.
  describe('with the pattern parsing of GitLab before 16.7', () => {
    it.each([
      ['~~~\n/close\n~~~', '/close'],
      ['```\n/close never closed', '/close never closed'],
      ['```\n/close\n```  \n/x', '/close'],
      ['x `\n```\ny`\n/close\n```', '/close'],
      // Ruby's ^ and $ break lines only at LF: U+2028 and U+2029 are ordinary characters.
      ['prefix' + LINE_SEPARATOR + '```\n/close\n```', '/close'],
      ['prefix' + PARAGRAPH_SEPARATOR + '```\n/close\n```', '/close'],
      // GitLab deletes every CR first, which joins a command split by one.
      ['/\rclose', '/close'],
    ])('finds the command line in %j', (body, line) => {
      expect(quickActionLine(body, ['patterns'])).toBe(line);
    });

    // GitLab's own pattern, translated: on LF-only text the linear scan must agree with it.
    it('agrees with the extractor pattern on generated bodies', () => {
      const reference =
        /^```[\s\S]+?\n```$|`[\s\S]+?`|^<[^>]+?>\n[\s\S]+?\n<\/[^>]+?>$|^>>>[\s\S]+?\n>>>$|^(\/[A-Za-z].*)$/gm;
      const pieces = [
        '```',
        '`',
        '<a>',
        '</a>',
        '<',
        '>',
        '>>>',
        '/close',
        '/1',
        'x',
        ' ',
        '\n',
        '\n',
      ];
      let seed = 7;
      const random = (n: number): number => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % n;
      };
      for (let i = 0; i < 5000; i++) {
        let body = '';
        for (let j = random(24); j >= 0; j--) body += pieces[random(pieces.length)];
        const expected = [...body.matchAll(reference)].find((m) => m[1] !== undefined)?.[1];
        expect([body, quickActionLine(body, ['patterns'])]).toEqual([body, expected]);
      }
    });

    // Unmatched openers must not rescan the rest of the text each time.
    it.each(['```x\n', '<a>\n', '>>>x\n'])(
      'scans repeated unmatched %j in linear time',
      (opener) => {
        const body = opener.repeat(Math.ceil(120_000 / opener.length));
        const started = Date.now();
        expect(quickActionLine(body, ['patterns'])).toBeUndefined();
        expect(Date.now() - started).toBeLessThan(300);
      },
    );

    it.each([
      '```sh\n/usr/bin/env node\n```',
      'text `\n/close\n` text',
      '<div>\n/close\n</div>',
      '>>>\n/close\n>>>',
      '  /close is indented',
      '```\r\n/close\r\n```\r\n',
    ])('allows %j', (body) => {
      expect(quickActionLine(body, ['patterns'])).toBeUndefined();
    });
  });

  it('refuses what either parsing would run when the version is unknown', () => {
    expect(quickActionLine('~~~\n/close\n~~~', ['markdown', 'patterns'])).toBe('/close');
    expect(quickActionLine('>>>\n```\n>>>\n/close', ['markdown', 'patterns'])).toBe('/close');
  });
});

describe('manage_work_item reply', () => {
  // The first page of threads comes with the work item; later pages are read by its ID.
  it('replies to a thread on the first page without another read', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD)])],
      CreateWorkItemNote: [created()],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Agreed' }),
    ).resolves.toMatchObject({ discussion_id: THREAD });
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('replies to a thread found on a later page, sending the bare ID as a global ID', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread('gid://gitlab/Discussion/other')], 'page-2')],
      WorkItemNoteThreads: [threads([thread(THREAD)])],
      CreateWorkItemNote: [created()],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: 'abc', body: 'Agreed' }),
    ).resolves.toMatchObject({ discussion_id: THREAD, note_id: 'gid://gitlab/Note/5' });
    expect(sent('WorkItemThreadTargetByIid')[0]).toMatchObject({
      namespacePath: 'test/project',
      iid: '7',
    });
    expect(sent('WorkItemNoteThreads')).toEqual([{ id: ITEM, after: 'page-2' }]);
    expect(sent('CreateWorkItemNote')[0]).toEqual({
      input: { noteableId: ITEM, discussionId: THREAD, body: 'Agreed' },
    });
  });

  // Older GitLab would post this reply to the other item that owns the discussion.
  it('refuses a discussion of another work item without posting', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread('gid://gitlab/Discussion/other')])],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow(`Discussion ${THREAD} is not a thread of this work item`);
    expect(sent('CreateWorkItemNote')).toHaveLength(0);
  });

  it('refuses a reply to a system note', async () => {
    route({ WorkItemThreadTargetByIid: [withThreads([thread(THREAD, { system: true })])] });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('system note, which takes no replies');
    expect(sent('CreateWorkItemNote')).toHaveLength(0);
  });

  // GitLab gives a reply its thread's visibility, so an internal reply to a public thread
  // would be posted publicly.
  it('refuses an internal reply to a public thread', async () => {
    route({ WorkItemThreadTargetByIid: [withThreads([thread(THREAD)])] });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi', internal: true }),
    ).rejects.toThrow('this thread is not internal');
    expect(sent('CreateWorkItemNote')).toHaveLength(0);
  });

  it('replies to an internal thread, reporting the reply as internal', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD, { internal: true })])],
      CreateWorkItemNote: [created({ internal: true })],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).resolves.toMatchObject({ internal: true });
    expect(sent('CreateWorkItemNote')[0]).toEqual({
      input: { noteableId: ITEM, discussionId: THREAD, body: 'Hi' },
    });
  });

  it('refuses a reply to an internal thread from an author below Reporter', async () => {
    route({
      WorkItemThreadTargetByIid: [
        withThreads([thread(THREAD, { internal: true })], null, {
          createNote: true,
          markNoteAsInternal: false,
        }),
      ],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('This thread is internal');
    expect(sent('CreateWorkItemNote')).toHaveLength(0);
  });

  it('refuses a reply the author may not post', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD)], null, { createNote: false })],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('You do not have permission to comment');
  });

  it('stops looking after a bounded number of thread pages', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread('gid://gitlab/Discussion/n0')], 'page-1')],
      WorkItemNoteThreads: Array.from({ length: 49 }, (_, i) =>
        threads([thread(`gid://gitlab/Discussion/n${i + 1}`)], `page-${i + 2}`),
      ),
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('is not among the first 5000 threads of this work item');
    expect(sent('WorkItemNoteThreads')).toHaveLength(49);
  });

  it('refuses when GitLab returns no discussions, on the first page or a later one', async () => {
    route({
      WorkItemThreadTargetByIid: [{ container: { item: target() } }],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('GitLab did not return the discussions of this work item');
    route({
      WorkItemThreadTargetByIid: [withThreads([], 'page-2')],
      WorkItemNoteThreads: [{ item: null }],
    });
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('GitLab did not return the discussions of this work item');
  });

  it('refuses a reply before any request when GitLab exposes no work item discussions', async () => {
    mockUnsupported.add('WorkItemWidgetNotes.discussions');
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: 'Hi' }),
    ).rejects.toThrow('does not expose work item discussions');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('refuses a quick action in a reply before any request', async () => {
    await expect(
      manage({ action: 'reply', ...lookup, discussion_id: THREAD, body: '/merge' }),
    ).rejects.toThrow('quick action');
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('manage_work_item resolve_thread', () => {
  it('resolves a thread of the work item', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD)])],
      ResolveWorkItemThread: [
        { discussionToggleResolve: { errors: [], discussion: { id: THREAD, resolved: true } } },
      ],
    });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: true }),
    ).resolves.toEqual({
      work_item_id: '19',
      discussion_id: THREAD,
      resolved: true,
      changed: true,
    });
    expect(sent('ResolveWorkItemThread')[0]).toEqual({ input: { id: THREAD, resolve: true } });
  });

  it('reopens a resolved thread', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD, {}, { resolved: true })])],
      ResolveWorkItemThread: [
        { discussionToggleResolve: { errors: [], discussion: { id: THREAD, resolved: false } } },
      ],
    });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: false }),
    ).resolves.toMatchObject({ resolved: false, changed: true });
  });

  it('writes nothing when the thread is already in the requested state', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD, {}, { resolved: true })])],
    });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: true }),
    ).resolves.toMatchObject({ resolved: true, changed: false });
    expect(sent('ResolveWorkItemThread')).toHaveLength(0);
  });

  it('refuses a thread that cannot be resolved', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD, {}, { resolvable: false })])],
    });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: true }),
    ).rejects.toThrow('This thread cannot be resolved');
    expect(sent('ResolveWorkItemThread')).toHaveLength(0);
  });

  // discussionToggleResolve takes any discussion, so a foreign one is refused here.
  it('refuses a thread of another work item', async () => {
    route({ WorkItemThreadTargetByIid: [withThreads([])] });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: true }),
    ).rejects.toThrow('is not a thread of this work item');
  });

  it.each([
    [
      { errors: ['Discussion failed to be resolved'], discussion: null },
      'GitLab refused to change the thread',
    ],
    [
      { errors: [], discussion: { id: THREAD, resolved: false } },
      'GitLab did not resolve the thread',
    ],
    // Without the thread in the answer the change may still have been made.
    [null, 'GitLab did not confirm whether the thread was resolved'],
    [{ errors: [], discussion: null }, 'GitLab did not confirm whether the thread was resolved'],
  ])('reports a change GitLab did not make or confirm (%j)', async (toggled, error) => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD)])],
      ResolveWorkItemThread: [{ discussionToggleResolve: toggled }],
    });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: true }),
    ).rejects.toThrow(error);
  });

  it('marks a lost answer to the change as unconfirmed', async () => {
    route({
      WorkItemThreadTargetByIid: [withThreads([thread(THREAD, {}, { resolved: true })])],
      ResolveWorkItemThread: [new Error('GitLab API timeout after 20000ms')],
    });
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD, resolved: false }),
    ).rejects.toThrow('GitLab did not confirm whether the thread was reopened');
  });

  it('requires the resolved state', async () => {
    await expect(
      manage({ action: 'resolve_thread', ...lookup, discussion_id: THREAD }),
    ).rejects.toThrow();
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
