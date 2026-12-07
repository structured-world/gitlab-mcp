import { securityToolRegistry } from '../../../../src/entities/security/registry';
import {
  ATTACH_SCAN_PROFILE,
  ATTACH_SCAN_PROFILE_WITHOUT_MODE,
  DETACH_SCAN_PROFILE,
  PROJECT_SCAN_PROFILES,
  SCAN_PROFILE_STATE,
  type ScanProfileNode,
} from '../../../../src/graphql/scanProfiles';
import { GraphQLResponseError } from '../../../../src/graphql/client';
import { gitlab } from '../../../../src/utils/gitlab-api';
import { graphqlConfirms, graphqlSupports } from '../../../../src/entities/instance-version';

const mockClient = { request: jest.fn() };

jest.mock('../../../../src/services/ConnectionManager', () => ({
  ConnectionManager: { getInstance: jest.fn(() => ({ getClient: () => mockClient })) },
}));
jest.mock('../../../../src/oauth/token-context', () => ({
  getGitLabApiUrlFromContext: () => undefined,
}));
jest.mock('../../../../src/utils/gitlab-api', () => ({ gitlab: { get: jest.fn() } }));
jest.mock('../../../../src/entities/instance-version', () => ({
  ...jest.requireActual('../../../../src/entities/instance-version'),
  graphqlSupports: jest.fn(() => true),
  graphqlConfirms: jest.fn(() => true),
}));

const mockGet = jest.mocked(gitlab.get);
const mockSupports = jest.mocked(graphqlSupports);
const mockConfirms = jest.mocked(graphqlConfirms);
/** A schema that is known and has no attach mode (GitLab 18.9-18.11). */
const withoutMode = () => {
  mockSupports.mockReturnValue(false);
  mockConfirms.mockReturnValue(false);
};
const manage = () => securityToolRegistry.get('manage_scan_profile')!;

const PROJECT_GID = 'gid://gitlab/Project/7';
const SAST: ScanProfileNode = {
  id: 'gid://gitlab/Security::ScanProfile/sast',
  name: 'Static Application Security Testing (SAST)',
  scanType: 'SAST',
  gitlabRecommended: true,
};
const CUSTOM_SAST: ScanProfileNode = {
  id: 'gid://gitlab/Security::ScanProfile/41',
  name: 'Team SAST',
  scanType: 'SAST',
  gitlabRecommended: false,
};
const SECRETS: ScanProfileNode = {
  id: 'gid://gitlab/Security::ScanProfile/secret_detection',
  name: 'Secret Detection',
  scanType: 'SECRET_DETECTION',
  gitlabRecommended: true,
};

/** The project's state before the write, then each scripted answer in order. */
function script(attached: ScanProfileNode[], ...answers: unknown[]) {
  mockClient.request.mockResolvedValueOnce({
    project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: attached },
    group: { availableSecurityScanProfiles: [SAST, SECRETS, CUSTOM_SAST] },
  });
  for (const answer of answers) mockClient.request.mockResolvedValueOnce(answer);
}
const after = (profiles: ScanProfileNode[]) => ({ project: { securityScanProfiles: profiles } });
const attachOk = { securityScanProfileAttach: { errors: [] } };
const calls = () => mockClient.request.mock.calls.map(([doc, vars]) => ({ doc, vars }));

beforeEach(() => {
  mockClient.request.mockReset();
  mockGet.mockReset();
  mockSupports.mockReset();
  mockSupports.mockReturnValue(true);
  mockConfirms.mockReset();
  mockConfirms.mockReturnValue(true);
});

describe('manage_scan_profile attach', () => {
  it("adds GitLab's default profile alongside others of its type and reports the result", async () => {
    script([CUSTOM_SAST], attachOk, after([CUSTOM_SAST, SAST]));

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
    });

    expect(calls()[0]).toEqual({
      doc: SCAN_PROFILE_STATE,
      vars: { project: 'team/app', group: 'team' },
    });
    // APPEND keeps the team's own SAST profile: nothing is removed without being asked.
    expect(calls()[1]).toEqual({
      doc: ATTACH_SCAN_PROFILE,
      vars: { profile: SAST.id, project: PROJECT_GID, mode: 'APPEND' },
    });
    expect(calls()[2]).toEqual({ doc: PROJECT_SCAN_PROFILES, vars: { project: 'team/app' } });
    expect(result).toEqual({
      project: { id: PROJECT_GID, path: 'team/app' },
      profile: { id: SAST.id, name: SAST.name, scan_type: 'sast' },
      changed: true,
      removed: [],
      kept: [{ id: CUSTOM_SAST.id, name: 'Team SAST', scan_type: 'sast' }],
      profiles: [
        { id: CUSTOM_SAST.id, name: 'Team SAST', scan_type: 'sast' },
        { id: SAST.id, name: SAST.name, scan_type: 'sast' },
      ],
    });
  });

  it('replaces the other profiles of the type only when asked', async () => {
    script([CUSTOM_SAST, SECRETS], attachOk, after([SECRETS, SAST]));

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
      replace_existing: true,
    });

    expect(calls()[1].vars).toEqual({ profile: SAST.id, project: PROJECT_GID, mode: 'SET' });
    expect(result).toMatchObject({
      changed: true,
      removed: [{ id: CUSTOM_SAST.id }],
      kept: [],
    });
    // A profile of another scan type is never touched.
    expect((result as { profiles: unknown[] }).profiles).toContainEqual({
      id: SECRETS.id,
      name: SECRETS.name,
      scan_type: 'secret_detection',
    });
  });

  it('writes nothing when the profile is already attached', async () => {
    // Once attached, a default profile is stored and listed under its own ID.
    const stored = { ...SAST, id: 'gid://gitlab/Security::ScanProfile/90' };
    script([stored]);

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
    });

    expect(mockClient.request).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ changed: false, kept: [] });
  });

  it('removes the others when the profile is attached and replacement is asked for', async () => {
    script([SAST, CUSTOM_SAST], attachOk, after([SAST]));

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
      replace_existing: true,
    });

    expect(calls()[1].vars).toMatchObject({ mode: 'SET' });
    expect(result).toMatchObject({ changed: true, removed: [{ id: CUSTOM_SAST.id }] });
  });

  describe('on GitLab whose attach takes no mode (it only adds)', () => {
    beforeEach(withoutMode);

    it('adds without a mode', async () => {
      script([], attachOk, after([SAST]));
      await manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' });
      expect(mockConfirms).toHaveBeenCalledWith('SecurityScanProfileAttachInput', 'mode');
      expect(calls()[1]).toEqual({
        doc: ATTACH_SCAN_PROFILE_WITHOUT_MODE,
        vars: { profile: SAST.id, project: PROJECT_GID },
      });
    });

    it('replaces by detaching the others after the new profile is attached', async () => {
      script([CUSTOM_SAST], attachOk, { securityScanProfileDetach: { errors: [] } }, after([SAST]));

      const result = await manage().handler({
        action: 'attach',
        project_id: 'team/app',
        scan_type: 'sast',
        replace_existing: true,
      });

      expect(calls().map((c) => c.doc)).toEqual([
        SCAN_PROFILE_STATE,
        ATTACH_SCAN_PROFILE_WITHOUT_MODE,
        DETACH_SCAN_PROFILE,
        PROJECT_SCAN_PROFILES,
      ]);
      expect(calls()[2].vars).toEqual({ profile: CUSTOM_SAST.id, project: PROJECT_GID });
      expect(result).toMatchObject({ changed: true, removed: [{ id: CUSTOM_SAST.id }] });
    });

    it('reports a replacement whose detach failed as partial, both profiles attached', async () => {
      script(
        [CUSTOM_SAST],
        attachOk,
        { securityScanProfileDetach: { errors: ['Not allowed'] } },
        after([CUSTOM_SAST, SAST]),
      );

      const result = await manage().handler({
        action: 'attach',
        project_id: 'team/app',
        scan_type: 'sast',
        replace_existing: true,
      });

      expect(result).toMatchObject({
        changed: true,
        removed: [],
        kept: [{ id: CUSTOM_SAST.id }],
        warnings: ['Not allowed'],
        partial: true,
      });
    });

    it('does not detach anything when the attach failed', async () => {
      script(
        [CUSTOM_SAST],
        { securityScanProfileAttach: { errors: ['Project has reached the maximum limit'] } },
        after([CUSTOM_SAST]),
      );

      await expect(
        manage().handler({
          action: 'attach',
          project_id: 'team/app',
          scan_type: 'sast',
          replace_existing: true,
        }),
      ).rejects.toThrow(
        'GitLab did not attach the Static Application Security Testing (SAST) profile to team/app (Project has reached the maximum limit)',
      );
      expect(calls().map((c) => c.doc)).not.toContain(DETACH_SCAN_PROFILE);
    });
  });

  it('reports a refused attach from the profiles GitLab holds afterwards', async () => {
    script(
      [],
      { securityScanProfileAttach: { errors: ['Project has reached the maximum limit'] } },
      after([]),
    );
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow('(Project has reached the maximum limit)');
  });

  it('reads the profiles back when the outcome of the write is unknown', async () => {
    mockClient.request
      .mockResolvedValueOnce({
        project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
        group: { availableSecurityScanProfiles: [SAST] },
      })
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockResolvedValueOnce(after([SAST]));

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
    });

    // The connection dropped after GitLab attached the profile: the result says so.
    expect(result).toMatchObject({ changed: true, warnings: ['socket hang up'] });
  });

  it('passes a request GitLab did not run through without reading back', async () => {
    const refusal = new GraphQLResponseError(
      ['The resource that you are attempting to access does not exist'],
      null,
    );
    mockClient.request
      .mockResolvedValueOnce({
        project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
        group: { availableSecurityScanProfiles: [SAST] },
      })
      .mockRejectedValueOnce(refusal);

    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toBe(refusal);
    expect(mockClient.request).toHaveBeenCalledTimes(2);
  });

  it('refuses before any write when the instance has no scan profiles for the project', async () => {
    mockClient.request.mockResolvedValueOnce({
      project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: null },
      group: null,
    });
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow('Security scan profiles are not available for this project');
    expect(mockClient.request).toHaveBeenCalledTimes(1);
  });

  it('names the profiles GitLab offers when it has no default for the scan type', async () => {
    mockClient.request.mockResolvedValueOnce({
      project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
      group: { availableSecurityScanProfiles: [SECRETS, CUSTOM_SAST] },
    });
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow(
      'GitLab offers no default sast scan profile for this project; available: Secret Detection (secret_detection), Team SAST (sast). Nothing was changed',
    );
    expect(mockClient.request).toHaveBeenCalledTimes(1);
  });

  it('reports a missing project', async () => {
    mockClient.request.mockResolvedValueOnce({ project: null, group: null });
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/gone', scan_type: 'sast' }),
    ).rejects.toThrow('Project "team/gone" not found or not accessible');
  });

  it('finds a project named by its numeric ID through its path', async () => {
    mockGet.mockResolvedValueOnce({ path_with_namespace: 'team/app' });
    script([SAST]);
    await manage().handler({ action: 'attach', project_id: 7, scan_type: 'sast' });
    expect(mockGet).toHaveBeenCalledWith('projects/7');
    expect(calls()[0].vars).toEqual({ project: 'team/app', group: 'team' });
  });

  it('says so when GitLab offers no profile at all', async () => {
    mockClient.request.mockResolvedValueOnce({
      project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
      group: { availableSecurityScanProfiles: [] },
    });
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow(
      'GitLab offers no default sast scan profile for this project. Nothing was changed',
    );
  });

  it('only detaches the others without a mode when the profile is already attached', async () => {
    withoutMode();
    script([SAST, CUSTOM_SAST], { securityScanProfileDetach: { errors: [] } }, after([SAST]));
    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
      replace_existing: true,
    });
    expect(calls().map((c) => c.doc)).toEqual([
      SCAN_PROFILE_STATE,
      DETACH_SCAN_PROFILE,
      PROJECT_SCAN_PROFILES,
    ]);
    expect(result).toMatchObject({ changed: true, removed: [{ id: CUSTOM_SAST.id }] });
  });

  it('fails when the profile is missing afterwards though GitLab reported no error', async () => {
    script([], attachOk, after([]));
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow(
      /^GitLab did not attach the Static Application Security Testing \(SAST\) profile to team\/app$/,
    );
  });

  // A read-back without the project's profiles says nothing about whether the write landed.
  it('reports a read-back without profiles as unconfirmed, not as a failed attach', async () => {
    for (const readBack of [{ project: null }, { project: { securityScanProfiles: null } }]) {
      mockClient.request.mockReset();
      script([], attachOk, readBack);
      await expect(
        manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
      ).rejects.toThrow(
        'GitLab did not confirm whether the Static Application Security Testing (SAST) profile was attached to team/app: it returned no profiles for the project afterwards. Check them before trying again',
      );
    }
  });

  // An earlier refusal kept the original profiles, so the call reports no change.
  it.each([
    ['SET refused', () => {}, { securityScanProfileAttach: { errors: ['Not allowed'] } }],
    [
      'detach refused without a mode',
      withoutMode,
      { securityScanProfileDetach: { errors: ['Not allowed'] } },
    ],
  ])(
    'reports a replacement that changed nothing as unchanged (%s)',
    async (_name, setup, answer) => {
      setup();
      script([SAST, CUSTOM_SAST], answer, after([SAST, CUSTOM_SAST]));
      const result = await manage().handler({
        action: 'attach',
        project_id: 'team/app',
        scan_type: 'sast',
        replace_existing: true,
      });
      expect(result).toMatchObject({
        changed: false,
        removed: [],
        kept: [{ id: CUSTOM_SAST.id }],
        warnings: ['Not allowed'],
        partial: true,
      });
    },
  );

  it('finds a project named by its URL-encoded path', async () => {
    script([SAST]);
    await manage().handler({ action: 'attach', project_id: 'team%2Fapp', scan_type: 'sast' });
    expect(calls()[0].vars).toEqual({ project: 'team/app', group: 'team' });
  });

  // Without a mode the attach only adds; a detach GitLab refuses afterwards must not hide
  // that the project already changed.
  it('reads back after a refused detach that followed an attach', async () => {
    withoutMode();
    const refusal = new GraphQLResponseError(['The resource is not available'], null);
    mockClient.request
      .mockResolvedValueOnce({
        project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [CUSTOM_SAST] },
        group: { availableSecurityScanProfiles: [SAST] },
      })
      .mockResolvedValueOnce(attachOk)
      .mockRejectedValueOnce(refusal)
      .mockResolvedValueOnce(after([CUSTOM_SAST, SAST]));

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
      replace_existing: true,
    });

    expect(result).toMatchObject({
      changed: true,
      kept: [{ id: CUSTOM_SAST.id }],
      warnings: [refusal.message],
      partial: true,
    });
  });

  // An unknown schema may belong to GitLab 18.9-18.11, which has no mode. Sending the attach
  // without a mode there is safe (it only adds); on 19.x it would replace, so the mode is tried
  // first and dropped only when GitLab refuses that argument.
  it('drops the mode when an unknown schema turns out to lack it', async () => {
    mockConfirms.mockReturnValue(false);
    mockSupports.mockReturnValue(true);
    mockClient.request
      .mockResolvedValueOnce({
        project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
        group: { availableSecurityScanProfiles: [SAST] },
      })
      .mockRejectedValueOnce(
        new GraphQLResponseError(
          ["Field 'securityScanProfileAttach' doesn't accept argument 'mode'"],
          null,
        ),
      )
      .mockResolvedValueOnce(attachOk)
      .mockResolvedValueOnce(after([SAST]));

    const result = await manage().handler({
      action: 'attach',
      project_id: 'team/app',
      scan_type: 'sast',
    });

    expect(calls().map((c) => c.doc)).toEqual([
      SCAN_PROFILE_STATE,
      ATTACH_SCAN_PROFILE,
      ATTACH_SCAN_PROFILE_WITHOUT_MODE,
      PROJECT_SCAN_PROFILES,
    ]);
    expect(result).toMatchObject({ changed: true });
  });

  it('keeps any other refusal of the attach under an unknown schema', async () => {
    mockConfirms.mockReturnValue(false);
    const refusal = new GraphQLResponseError(['The resource is not available'], null);
    mockClient.request
      .mockResolvedValueOnce({
        project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
        group: { availableSecurityScanProfiles: [SAST] },
      })
      .mockRejectedValueOnce(refusal);
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toBe(refusal);
    expect(mockClient.request).toHaveBeenCalledTimes(2);
  });

  it('keeps a non-Error failure of the write as its text', async () => {
    mockClient.request
      .mockResolvedValueOnce({
        project: { id: PROJECT_GID, fullPath: 'team/app', securityScanProfiles: [] },
        group: { availableSecurityScanProfiles: [SAST] },
      })
      .mockRejectedValueOnce('aborted')
      .mockResolvedValueOnce(after([]));
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow('(aborted)');
  });

  it('reports a numeric project ID GitLab does not resolve', async () => {
    mockGet.mockResolvedValueOnce({});
    await expect(
      manage().handler({ action: 'attach', project_id: '404', scan_type: 'sast' }),
    ).rejects.toThrow('Project "404" not found or not accessible');
    expect(mockClient.request).not.toHaveBeenCalled();
  });

  it('treats an answer without the mutation result as unconfirmed and reads back', async () => {
    script([], { securityScanProfileAttach: null }, after([]));
    await expect(
      manage().handler({ action: 'attach', project_id: 'team/app', scan_type: 'sast' }),
    ).rejects.toThrow('(GitLab returned no result for the change)');
  });

  it('refuses scan types that start agents instead of a scanner', async () => {
    for (const scanType of ['business_logic', 'skillguard', 'triage_and_remediation']) {
      await expect(
        manage().handler({ action: 'attach', project_id: 'team/app', scan_type: scanType }),
      ).rejects.toThrow();
    }
    expect(mockClient.request).not.toHaveBeenCalled();
  });
});
