import { z } from 'zod';
import { IntegrationTestHelper } from '../helpers/registry-helper';
import { getTestData, GITLAB_API_URL, GITLAB_TOKEN } from '../../setup/testConfig';

const Commits = z.array(z.looseObject({ id: z.string() })).min(2);
const Comments = z.array(z.looseObject({ note: z.string(), author: z.looseObject({}) }));
const Events = z.array(z.looseObject({ author_id: z.number() }));
const CurrentUser = z.looseObject({ id: z.number(), username: z.string() });

/** A raw REST call for setup the tools do not offer (posting a commit comment). */
async function rest(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${GITLAB_API_URL}/api/v4/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${GITLAB_TOKEN}`, 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

// The suite comments on a commit of the suite-owned project under test/, which teardown deletes.
describe('browse_events user_id and browse_commits comments - GitLab integration', () => {
  let helper: IntegrationTestHelper;
  let project: string;
  let commented: string;
  let uncommented: string;
  let me: z.infer<typeof CurrentUser>;

  beforeAll(async () => {
    const data = getTestData();
    if (!data.project?.path_with_namespace?.startsWith('test/')) {
      throw new Error('These tests require the suite-owned project under test/');
    }
    project = data.project.path_with_namespace;
    helper = new IntegrationTestHelper();
    await helper.initialize();

    const commits = Commits.parse(
      await helper.executeTool('browse_commits', { action: 'list', project_id: project }),
    );
    [commented, uncommented] = [commits[0].id, commits[1].id];
    const encoded = encodeURIComponent(project);
    for (const note of ['First commit comment', 'Second commit comment']) {
      await rest(`projects/${encoded}/repository/commits/${commented}/comments`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
    }
    me = CurrentUser.parse(await rest('user'));
  });

  it('lists the comments of a commit oldest first, page by page', async () => {
    const all = Comments.parse(
      await helper.executeTool('browse_commits', {
        action: 'comments',
        project_id: project,
        sha: commented,
      }),
    );
    expect(all.map((comment) => comment.note)).toEqual([
      'First commit comment',
      'Second commit comment',
    ]);

    const second = Comments.parse(
      await helper.executeTool('browse_commits', {
        action: 'comments',
        project_id: project,
        sha: commented,
        per_page: 1,
        page: 2,
      }),
    );
    expect(second.map((comment) => comment.note)).toEqual(['Second commit comment']);
  });

  it('returns an empty list for a commit without comments', async () => {
    await expect(
      helper.executeTool('browse_commits', {
        action: 'comments',
        project_id: project,
        sha: uncommented,
      }),
    ).resolves.toEqual([]);
  });

  it('reports an unknown commit with its reason', async () => {
    await expect(
      helper.executeTool('browse_commits', {
        action: 'comments',
        project_id: project,
        sha: '0000000000000000000000000000000000000000',
      }),
    ).rejects.toThrow('404 Commit Not Found');
  });

  it("reads a named user's contribution events, by username and by ID", async () => {
    const byName = Events.parse(
      await helper.executeTool('browse_events', {
        action: 'user',
        user_id: me.username,
        per_page: 5,
      }),
    );
    expect(byName.length).toBeGreaterThan(0);
    expect(byName.every((event) => event.author_id === me.id)).toBe(true);

    const byId = Events.parse(
      await helper.executeTool('browse_events', { action: 'user', user_id: me.id, per_page: 5 }),
    );
    // Two reads of a live feed may differ, so each is checked for the same author.
    expect(byId.length).toBeGreaterThan(0);
    expect(byId.every((event) => event.author_id === me.id)).toBe(true);
  });

  it('reports an unknown user with its reason', async () => {
    await expect(
      helper.executeTool('browse_events', {
        action: 'user',
        user_id: 'no-such-user-for-events-test',
      }),
    ).rejects.toThrow('404 User Not Found');
  });
});
