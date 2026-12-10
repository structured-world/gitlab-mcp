import { coreToolRegistry } from '../../../../src/entities/core/registry';
import { ConnectionManager } from '../../../../src/services/ConnectionManager';
import type { GitLabInstanceInfo } from '../../../../src/services/GitLabVersionDetector';
import { installFetchMock, mockOk, mockEnhancedFetch } from '../../helpers/fetch-mock';

jest.mock('../../../../src/utils/fetch', () => ({ enhancedFetch: jest.fn() }));
installFetchMock();

const API = 'https://gitlab.example.com/api/v4';

const create = (args: Record<string, unknown>) =>
  coreToolRegistry.get('manage_project')!.handler({ action: 'create', ...args });

/** The next request answers 404: the project path is free. */
const mockNotFound = () =>
  mockEnhancedFetch.mockResolvedValueOnce({
    ok: false,
    status: 404,
    statusText: 'Not Found',
  } as unknown as Response);

/** The next request is refused with GitLab's error body. */
const mockRefused = (status: number, statusText: string, body: unknown) =>
  mockEnhancedFetch.mockResolvedValueOnce({
    ok: false,
    status,
    statusText,
    text: jest.fn().mockResolvedValue(JSON.stringify(body)),
  } as unknown as Response);

/** Destination group lookup, free path check, then the project GitLab created. */
function mockGroupCreate(project: Record<string, unknown>): void {
  mockOk({ id: 7, full_path: 'test/team' });
  mockNotFound();
  mockOk(project);
}

const sentBody = (): URLSearchParams => {
  const post = mockEnhancedFetch.mock.calls.find(([, init]) => init?.method === 'POST');
  return new URLSearchParams(String(post![1]!.body));
};

const urls = (): string[] => mockEnhancedFetch.mock.calls.map(([url]) => url);

function onTier(tier: GitLabInstanceInfo['tier']): jest.SpyInstance {
  return jest
    .spyOn(ConnectionManager.getInstance(), 'getInstanceInfo')
    .mockReturnValue({ version: '19.6.0', tier } as GitLabInstanceInfo);
}

describe('manage_project create', () => {
  afterEach(() => jest.restoreAllMocks());

  describe('without a template', () => {
    // The collision check must look at the path the project is created with, not its name:
    // a name with spaces or capitals never matches an existing slug.
    it('checks the generated slug for a collision and creates the project there', async () => {
      mockGroupCreate({
        id: 50,
        path_with_namespace: 'test/team/my-service',
        import_status: 'none',
      });

      const result = await create({ name: 'My Service', namespace: 'test/team' });

      expect(urls()).toEqual([
        `${API}/namespaces/test%2Fteam`,
        `${API}/projects/test%2Fteam%2Fmy-service`,
        `${API}/projects`,
      ]);
      expect(sentBody().get('path')).toBe('my-service');
      expect(sentBody().get('namespace_id')).toBe('7');
      expect(result).toMatchObject({
        id: 50,
        validation: { namespace_resolved: 'test/team -> 7', path: 'my-service' },
        provisioning: { state: 'ready' },
      });
    });

    // A project without a namespace goes into the caller's own namespace, named after the
    // username; the collision check must look there, not at a placeholder path.
    it("checks the caller's own namespace when no namespace is given", async () => {
      mockOk({ id: 3, username: 'alice' });
      mockNotFound();
      mockOk({ id: 51, path_with_namespace: 'alice/new-repo', import_status: 'none' });

      const result = await create({ name: 'new-repo' });

      expect(urls()).toEqual([
        `${API}/user`,
        `${API}/projects/alice%2Fnew-repo`,
        `${API}/projects`,
      ]);
      expect(sentBody().has('namespace_id')).toBe(false);
      expect(result).toMatchObject({
        validation: { namespace_resolved: 'alice', path: 'new-repo' },
      });
    });

    // An explicit path is used as given, both for the collision check and the request.
    it('uses an explicit path for the check and the request', async () => {
      mockGroupCreate({ id: 52, import_status: 'none' });

      await create({ name: 'Billing API', path: 'billing_api', namespace: 'test/team' });

      expect(urls()[1]).toBe(`${API}/projects/test%2Fteam%2Fbilling_api`);
      expect(sentBody().get('path')).toBe('billing_api');
    });

    // An existing project at the chosen path stops the call before anything is created.
    it('refuses a path that is already taken', async () => {
      mockOk({ id: 7, full_path: 'test/team' });
      mockOk({ id: 999 });

      await expect(
        create({ name: 'Taken', path: 'taken', namespace: 'test/team' }),
      ).rejects.toThrow("Project 'test/team/taken' already exists (ID: 999).");
      expect(mockEnhancedFetch).toHaveBeenCalledTimes(2);
    });

    // GitLab's reason for refusing the create reaches the caller.
    it("reports GitLab's reason when the create is refused", async () => {
      mockOk({ id: 7, full_path: 'test/team' });
      mockNotFound();
      mockRefused(400, 'Bad Request', { message: { name: ['has already been taken'] } });

      await expect(create({ name: 'Dup', namespace: 'test/team' })).rejects.toThrow(
        'GitLab API error: 400 Bad Request: {"name":["has already been taken"]}',
      );
    });
  });

  describe('from a built-in template', () => {
    // A built-in template is named; GitLab imports it in the background, so the project is
    // reported as still being provisioned.
    it('sends the template name and reports the import in progress', async () => {
      mockGroupCreate({ id: 60, import_status: 'scheduled' });

      const result = await create({
        name: 'web',
        namespace: 'test/team',
        template_name: 'express',
      });

      expect(sentBody().get('template_name')).toBe('express');
      expect(sentBody().has('use_custom_template')).toBe(false);
      expect(result).toMatchObject({
        provisioning: { state: 'importing', import_status: 'scheduled' },
      });
    });

    // An unknown or disabled template is GitLab's refusal, reported with its reason.
    it('reports an unknown template with GitLab reason', async () => {
      mockOk({ id: 7, full_path: 'test/team' });
      mockNotFound();
      mockRefused(400, 'Bad Request', {
        message: { template_name: ["'nope' is unknown or invalid"] },
      });

      await expect(
        create({ name: 'web', namespace: 'test/team', template_name: 'nope' }),
      ).rejects.toThrow(`{"template_name":["'nope' is unknown or invalid"]}`);
    });

    // A project GitLab created without importing the template is not reported as success.
    it('fails when GitLab created the project without the template', async () => {
      mockGroupCreate({ id: 61, path_with_namespace: 'test/team/web', import_status: 'none' });

      await expect(
        create({ name: 'web', namespace: 'test/team', template_name: 'express' }),
      ).rejects.toThrow(
        "Project 'test/team/web' (ID: 61) was created without the requested template",
      );
    });

    // A failed import is reported as failed, with GitLab's error.
    it('reports a failed template import', async () => {
      mockGroupCreate({ id: 62, import_status: 'failed', import_error: 'archive is corrupt' });

      const result = await create({
        name: 'web',
        namespace: 'test/team',
        template_name: 'express',
      });

      expect(result).toMatchObject({
        provisioning: {
          state: 'failed',
          import_status: 'failed',
          import_error: 'archive is corrupt',
        },
      });
    });
  });

  describe('from a custom template', () => {
    // A custom template is chosen by project ID, with the group holding group-level templates.
    it('sends the custom template and its source group on Premium', async () => {
      onTier('premium');
      mockGroupCreate({ id: 70, import_status: 'finished' });

      const result = await create({
        name: 'svc',
        namespace: 'test/team',
        template_project_id: 42,
        template_group_id: 9,
      });

      expect(sentBody().get('use_custom_template')).toBe('true');
      expect(sentBody().get('template_project_id')).toBe('42');
      expect(sentBody().get('group_with_project_templates_id')).toBe('9');
      expect(sentBody().has('template_name')).toBe(false);
      expect(result).toMatchObject({ provisioning: { state: 'ready', import_status: 'finished' } });
    });

    // Coercion would turn true into project 1 and [42] into project 42, selecting a real
    // template from a malformed value; only numbers and numeric strings are IDs.
    it.each([
      ['template_project_id', true],
      ['template_project_id', [42]],
      ['template_project_id', 1.5],
      ['template_group_id', true],
      ['template_group_id', [9]],
    ])('refuses %s %j before any request', async (field, value) => {
      onTier('premium');

      await expect(
        create({ name: 'svc', namespace: 'test/team', template_project_id: 42, [field]: value }),
      ).rejects.toThrow();
      expect(mockEnhancedFetch).not.toHaveBeenCalled();
    });

    // A numeric string is an ID like a number, as for the other ID fields.
    it('accepts template IDs given as numeric strings', async () => {
      onTier('premium');
      mockGroupCreate({ id: 71, import_status: 'scheduled' });

      await create({
        name: 'svc',
        namespace: 'test/team',
        template_project_id: '42',
        template_group_id: '9',
      });

      expect(sentBody().get('template_project_id')).toBe('42');
      expect(sentBody().get('group_with_project_templates_id')).toBe('9');
    });

    // GitLab Free ignores the custom template flag and would create the wrong project, so the
    // call is refused before anything is sent.
    it('is refused on GitLab Free before any request', async () => {
      onTier('free');

      await expect(
        create({ name: 'svc', namespace: 'test/team', template_project_id: 42 }),
      ).rejects.toThrow('Custom project templates need GitLab Premium or Ultimate');
      expect(mockEnhancedFetch).not.toHaveBeenCalled();
    });
  });

  describe('GitLab responses', () => {
    // A namespace answer without an ID would send namespace_id=undefined and create the
    // project in the caller's own namespace instead.
    it('refuses a namespace answer without an ID before creating anything', async () => {
      mockOk({ full_path: 'test/team' });

      await expect(create({ name: 'svc', namespace: 'test/team' })).rejects.toThrow(
        "Unexpected GitLab response for namespace 'test/team'",
      );
      expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
    });

    // An unreadable user answer has no username to build the destination path from.
    it('refuses a current user answer without a username', async () => {
      mockOk({ id: 3 });

      await expect(create({ name: 'svc' })).rejects.toThrow(
        'Unexpected GitLab response for the current user',
      );
      expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
    });

    // A malformed import status must not be reported as an import in progress.
    it('names the created project when its answer cannot be read', async () => {
      mockGroupCreate({ id: 63, import_status: false });

      await expect(
        create({ name: 'web', namespace: 'test/team', template_name: 'express' }),
      ).rejects.toThrow("Unexpected GitLab response for the project created at 'test/team/web'");
    });

    // A truncated body after a successful create still names where the project now exists, so
    // the caller checks it there instead of creating it again.
    it('names the created project when its answer is not JSON', async () => {
      mockOk({ id: 7, full_path: 'test/team' });
      mockNotFound();
      mockEnhancedFetch.mockResolvedValueOnce({
        ok: true,
        status: 201,
        statusText: 'Created',
        json: jest.fn().mockRejectedValue(new SyntaxError('Unexpected end of JSON input')),
      } as unknown as Response);

      await expect(create({ name: 'web', namespace: 'test/team' })).rejects.toThrow(
        "Unexpected GitLab response for the project created at 'test/team/web': SyntaxError: Unexpected end of JSON input",
      );
    });

    // The created project's other fields are returned unchanged.
    it('keeps every field of the created project', async () => {
      mockGroupCreate({ id: 64, import_status: 'none', web_url: 'https://gitlab.example.com/x' });

      expect(await create({ name: 'x', namespace: 'test/team' })).toMatchObject({
        web_url: 'https://gitlab.example.com/x',
      });
    });

    // Without a returned path the error names the path the create was sent to.
    it('names the requested path when GitLab omits it from a templateless answer', async () => {
      mockGroupCreate({ id: 65 });

      await expect(
        create({ name: 'web', namespace: 'test/team', template_name: 'express' }),
      ).rejects.toThrow(
        "Project 'test/team/web' (ID: 65) was created without the requested template",
      );
    });

    // A failed import without GitLab's error still reports the failure.
    it('reports a failed import without an error text', async () => {
      mockGroupCreate({ id: 66, import_status: 'canceled' });

      expect(
        await create({ name: 'web', namespace: 'test/team', template_name: 'express' }),
      ).toMatchObject({
        provisioning: { state: 'failed', import_status: 'canceled', import_error: null },
      });
    });

    // Each shape of a refusal body yields the most specific reason available.
    it.each([
      ['a string message', JSON.stringify({ message: '403 Forbidden' }), ': 403 Forbidden'],
      ['an error field', JSON.stringify({ error: 'invalid_scope' }), ': invalid_scope'],
      ['a plain text body', 'gateway down', ': gateway down'],
      ['a JSON body without a reason', JSON.stringify({ other: 1 }), ': {"other":1}'],
    ])('reports a refusal with %s', async (_shape, body, reason) => {
      mockOk({ id: 7, full_path: 'test/team' });
      mockNotFound();
      mockEnhancedFetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: jest.fn().mockResolvedValue(body),
      } as unknown as Response);

      await expect(create({ name: 'svc', namespace: 'test/team' })).rejects.toThrow(
        `GitLab API error: 403 Forbidden${reason}`,
      );
    });

    // A refusal whose body cannot be read still reports the status.
    it.each([
      ['an empty body', () => Promise.resolve('')],
      ['an unreadable body', () => Promise.reject(new Error('aborted'))],
    ])('reports a refusal with %s by its status alone', async (_shape, text) => {
      mockOk({ id: 7, full_path: 'test/team' });
      mockNotFound();
      mockEnhancedFetch.mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        text,
      } as unknown as Response);

      await expect(create({ name: 'svc', namespace: 'test/team' })).rejects.toThrow(
        /^GitLab API error: 502 Bad Gateway$/,
      );
    });
  });

  describe('conflicting options', () => {
    // Each conflict is refused before any request, so nothing is created by mistake.
    it.each([
      [
        { template_name: 'express', template_project_id: 42 },
        'template_name and template_project_id cannot be combined',
      ],
      [{ template_group_id: 9 }, 'template_group_id needs template_project_id'],
      [
        { template_name: 'express', initialize_with_readme: true },
        'initialize_with_readme cannot be combined with a template',
      ],
    ])('refuses %j', async (options, message) => {
      onTier('premium');

      await expect(create({ name: 'svc', namespace: 'test/team', ...options })).rejects.toThrow(
        message,
      );
      expect(mockEnhancedFetch).not.toHaveBeenCalled();
    });
  });
});
