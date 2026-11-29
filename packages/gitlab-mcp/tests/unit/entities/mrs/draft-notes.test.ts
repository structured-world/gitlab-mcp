import { mrsToolRegistry } from '../../../../src/entities/mrs/registry';
import { gitlab } from '../../../../src/utils/gitlab-api';

jest.mock('../../../../src/utils/gitlab-api', () => ({
  gitlab: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  toQuery: jest.fn(),
}));

// The detected instance version drives every boundary below; undefined means not detected.
let mockVersion: string | undefined;
jest.mock('../../../../src/entities/instance-version', () => {
  const { parseVersion } = jest.requireActual('../../../../src/utils/version');
  return {
    ...jest.requireActual('../../../../src/entities/instance-version'),
    currentInstance: () => (mockVersion ? { version: mockVersion, tier: 'free' } : undefined),
    instanceAtLeast: (min: string) =>
      mockVersion === undefined || parseVersion(mockVersion) >= parseVersion(min),
  };
});

const mockGitlab = gitlab as jest.Mocked<typeof gitlab>;
const drafts = mrsToolRegistry.get('manage_draft_notes')!;
const DRAFTS = 'projects/group%2Frepo/merge_requests/8/draft_notes';

const POSITION = {
  base_sha: 'b',
  start_sha: 's',
  head_sha: 'h',
  position_type: 'text' as const,
  new_path: 'a.ts',
  new_line: 3,
};
const POSITION_FIELDS = {
  'position[base_sha]': 'b',
  'position[start_sha]': 's',
  'position[head_sha]': 'h',
  'position[position_type]': 'text',
  'position[new_path]': 'a.ts',
  'position[new_line]': 3,
};
// A diff draft as GitLab returns it: unset fields come back as null.
const STORED = { ...POSITION, old_path: 'a.ts', old_line: null, line_range: null };
const STORED_FIELDS = { ...POSITION_FIELDS, 'position[old_path]': 'a.ts' };
// A general draft as GitLab documents it: a text position whose SHAs, paths and lines are null.
const GENERAL = {
  base_sha: null,
  start_sha: null,
  head_sha: null,
  old_path: null,
  new_path: null,
  position_type: 'text',
  old_line: null,
  new_line: null,
  line_range: null,
};
const RANGE = {
  start: { line_code: 'abc_1_1', type: 'new' as const, new_line: 1 },
  end: { line_code: 'abc_3_3', type: 'new' as const, new_line: 3 },
};

const create = (extra: Record<string, unknown> = {}) =>
  drafts.handler({
    action: 'create',
    project_id: 'group/repo',
    merge_request_iid: '8',
    note: 'draft',
    ...extra,
  });
const update = (extra: Record<string, unknown> = {}) =>
  drafts.handler({
    action: 'update',
    project_id: 'group/repo',
    merge_request_iid: '8',
    draft_note_id: 5,
    note: 'edited',
    ...extra,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockVersion = undefined;
});

describe('manage_draft_notes create', () => {
  // Before 16.3 GitLab ignores position fields and keeps a general draft: refused before writing.
  it.each(['16.0.0', '16.2.9'])('refuses a diff draft on %s without writing', async (version) => {
    mockVersion = version;

    await expect(create({ position: POSITION })).rejects.toThrow(
      'A draft note on a diff line requires GitLab 16.3+',
    );
    expect(mockGitlab.post).not.toHaveBeenCalled();
  });

  it('creates a diff draft from 16.3 and returns it', async () => {
    mockVersion = '16.3.0';
    const draft = { id: 9, position: STORED };
    mockGitlab.post.mockResolvedValueOnce(draft);

    await expect(create({ position: POSITION })).resolves.toEqual(draft);
    expect(mockGitlab.post).toHaveBeenCalledWith(DRAFTS, {
      body: { note: 'draft', ...POSITION_FIELDS },
      contentType: 'form',
    });
    expect(mockGitlab.delete).not.toHaveBeenCalled();
  });

  it('creates a general draft on any version without a position check', async () => {
    mockVersion = '16.0.0';
    const draft = { id: 4, position: {} };
    mockGitlab.post.mockResolvedValueOnce(draft);

    await expect(create()).resolves.toEqual(draft);
    expect(mockGitlab.post).toHaveBeenCalledWith(DRAFTS, {
      body: { note: 'draft' },
      contentType: 'form',
    });
  });

  it('sends the reply discussion and commit when given', async () => {
    mockGitlab.post.mockResolvedValueOnce({ id: 6 });

    await create({ in_reply_to_discussion_id: 'abc', commit_id: 'c0ffee' });

    expect(mockGitlab.post).toHaveBeenCalledWith(DRAFTS, {
      body: { note: 'draft', in_reply_to_discussion_id: 'abc', commit_id: 'c0ffee' },
      contentType: 'form',
    });
  });

  // An undetected version passes the gate; the general draft an old instance makes is removed.
  it('deletes the general draft GitLab made of a diff draft and refuses', async () => {
    mockGitlab.post.mockResolvedValueOnce({ id: 9, position: {} });
    mockGitlab.delete.mockResolvedValueOnce(undefined);

    await expect(create({ position: POSITION })).rejects.toThrow(
      'GitLab dropped the position of the draft note (requires GitLab 16.3+), so the general draft it created was deleted.',
    );
    expect(mockGitlab.delete).toHaveBeenCalledWith(`${DRAFTS}/9`);
  });

  // The empty position GitLab returns for a general draft is not the diff position sent.
  it('deletes a general draft returned with an empty text position and refuses', async () => {
    mockGitlab.post.mockResolvedValueOnce({ id: 9, position: GENERAL });
    mockGitlab.delete.mockResolvedValueOnce(undefined);

    await expect(create({ position: POSITION })).rejects.toThrow(
      'so the general draft it created was deleted.',
    );
    expect(mockGitlab.delete).toHaveBeenCalledWith(`${DRAFTS}/9`);
  });

  it('names the general draft it could not delete', async () => {
    mockGitlab.post.mockResolvedValueOnce({ id: 9 });
    mockGitlab.delete.mockRejectedValueOnce(new Error('500'));

    await expect(create({ position: POSITION })).rejects.toThrow(
      'and the general draft 9 it created could not be deleted.',
    );
  });

  it('says a general draft may remain when GitLab returned no ID', async () => {
    mockGitlab.post.mockResolvedValueOnce(undefined);

    await expect(create({ position: POSITION })).rejects.toThrow(
      'it returned no ID, so a general draft may remain.',
    );
    expect(mockGitlab.delete).not.toHaveBeenCalled();
  });
});

describe('manage_draft_notes update with a position', () => {
  // Before 16.3 the update keeps only the text, so a new position would be lost silently.
  it('refuses a new position on 16.2 without writing', async () => {
    mockVersion = '16.2.0';

    await expect(update({ position: POSITION })).rejects.toThrow(
      'A draft note on a diff line requires GitLab 16.3+',
    );
    expect(mockGitlab.put).not.toHaveBeenCalled();
  });

  it('moves a draft from 16.3 without reading it first', async () => {
    mockVersion = '16.3.0';
    const draft = { id: 5, position: STORED };
    mockGitlab.put.mockResolvedValueOnce(draft);

    await expect(update({ position: POSITION })).resolves.toEqual(draft);
    expect(mockGitlab.get).not.toHaveBeenCalled();
    expect(mockGitlab.put).toHaveBeenCalledWith(`${DRAFTS}/5`, {
      body: { note: 'edited', ...POSITION_FIELDS },
      contentType: 'form',
    });
  });

  // Undetected version on an old instance: GitLab answers with the old position.
  it('reports a position GitLab did not store', async () => {
    mockGitlab.put.mockResolvedValueOnce({ id: 5, position: { ...STORED, new_line: 7 } });

    await expect(update({ position: POSITION })).rejects.toThrow(
      'The draft note text was updated, but GitLab did not store the new position',
    );
  });

  // Scalar fields alone do not prove the move: a kept old range or image size is reported too.
  it.each([
    ['a line range', { line_range: RANGE }, { line_range: { ...RANGE, end: RANGE.start } }],
    [
      'an image size',
      { position_type: 'image', width: 200 },
      { position_type: 'image', width: 100 },
    ],
  ])('reports %s GitLab did not store', async (_name, sent, answered) => {
    mockGitlab.put.mockResolvedValueOnce({ id: 5, position: { ...STORED, ...answered } });

    await expect(update({ position: { ...POSITION, ...sent } })).rejects.toThrow(
      'GitLab did not store the new position',
    );
  });

  it('reports a line range GitLab answered without', async () => {
    mockGitlab.put.mockResolvedValueOnce({ id: 5, position: STORED });

    await expect(update({ position: { ...POSITION, line_range: RANGE } })).rejects.toThrow(
      'GitLab did not store the new position',
    );
  });

  // A field passed as undefined was not sent, so whatever GitLab stores for it is not compared.
  it('ignores a position field passed as undefined', async () => {
    const draft = { id: 5, position: STORED };
    mockGitlab.put.mockResolvedValueOnce(draft);

    await expect(update({ position: { ...POSITION, old_line: undefined } })).resolves.toEqual(
      draft,
    );
  });

  it('accepts a stored line range with fields GitLab added', async () => {
    const answered = { ...RANGE, start: { ...RANGE.start, old_line: null } };
    const draft = { id: 5, position: { ...STORED, line_range: answered } };
    mockGitlab.put.mockResolvedValueOnce(draft);

    await expect(update({ position: { ...POSITION, line_range: RANGE } })).resolves.toEqual(draft);
  });

  it('reports a position GitLab answered without', async () => {
    mockGitlab.put.mockResolvedValueOnce({ id: 5, position: {} });

    await expect(update({ position: POSITION })).rejects.toThrow(
      'GitLab did not store the new position',
    );
  });
});

describe('manage_draft_notes text-only update', () => {
  // From 16.3 to 19.4 an omitted position is stored as nil: the current one is sent again.
  it.each(['16.3.0', '19.4.9'])(
    'sends the current position of a diff draft again on %s',
    async (version) => {
      mockVersion = version;
      mockGitlab.get.mockResolvedValueOnce({ id: 5, position: STORED });
      mockGitlab.put.mockResolvedValueOnce({ id: 5, position: STORED });

      await update();

      expect(mockGitlab.get).toHaveBeenCalledWith(`${DRAFTS}/5`);
      expect(mockGitlab.put).toHaveBeenCalledWith(`${DRAFTS}/5`, {
        body: { note: 'edited', ...STORED_FIELDS },
        contentType: 'form',
      });
    },
  );

  it('sends the current position again when the version is not detected', async () => {
    mockGitlab.get.mockResolvedValueOnce({ id: 5, position: STORED });
    mockGitlab.put.mockResolvedValueOnce({ id: 5 });

    await update();

    expect(mockGitlab.put).toHaveBeenCalledWith(`${DRAFTS}/5`, {
      body: { note: 'edited', ...STORED_FIELDS },
      contentType: 'form',
    });
  });

  // Re-sending the empty text position would fail: GitLab requires the SHAs with any position.
  it.each([
    ['an empty object', {}],
    ['the documented empty text position', GENERAL],
  ])('sends only the text for a general draft stored as %s', async (_name, position) => {
    mockVersion = '18.10.0';
    mockGitlab.get.mockResolvedValueOnce({ id: 5, position });
    mockGitlab.put.mockResolvedValueOnce({ id: 5 });

    await update();

    expect(mockGitlab.put).toHaveBeenCalledWith(`${DRAFTS}/5`, {
      body: { note: 'edited' },
      contentType: 'form',
    });
  });

  // 19.5 keeps an omitted position and before 16.3 the update never touches it: no read.
  it.each(['19.5.0', '16.2.0'])('sends only the text without reading on %s', async (version) => {
    mockVersion = version;
    mockGitlab.put.mockResolvedValueOnce({ id: 5 });

    await update();

    expect(mockGitlab.get).not.toHaveBeenCalled();
    expect(mockGitlab.put).toHaveBeenCalledWith(`${DRAFTS}/5`, {
      body: { note: 'edited' },
      contentType: 'form',
    });
  });
});
