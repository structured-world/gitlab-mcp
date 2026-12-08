import { securityToolRegistry } from '../../../../src/entities/security/registry';
import {
  CREATE_VULN_ISSUE,
  GET_VULN,
  OVERRIDE_VULN_SEVERITY,
  VULN_ISSUE_TARGETS,
} from '../../../../src/graphql/vulnerabilities';
import { GraphQLResponseError } from '../../../../src/graphql/client';
import { gitlab } from '../../../../src/utils/gitlab-api';
import { graphqlSupports, instanceAtLeast } from '../../../../src/entities/instance-version';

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
  instanceAtLeast: jest.fn(() => true),
}));

const mockGet = jest.mocked(gitlab.get);
const mockSupports = jest.mocked(graphqlSupports);
const mockAtLeast = jest.mocked(instanceAtLeast);
const manage = (args: Record<string, unknown>) =>
  securityToolRegistry.get('manage_vulnerability')!.handler(args);
const docs = () => mockClient.request.mock.calls.map(([doc]) => doc);

const VULN_GID = 'gid://gitlab/Vulnerability/5';
const vuln = (severity: string) => ({
  id: VULN_GID,
  title: 'SQL injection',
  severity,
  state: 'DETECTED',
  project: { fullPath: 'team/app' },
});

beforeEach(() => {
  mockClient.request.mockReset();
  mockGet.mockReset();
  mockSupports.mockReset();
  mockSupports.mockReturnValue(true);
  mockAtLeast.mockReset();
  mockAtLeast.mockReturnValue(true);
});

describe('manage_vulnerability update_severity', () => {
  const update = (extra: Record<string, unknown> = {}) =>
    manage({
      action: 'update_severity',
      vulnerability_id: 5,
      severity: 'LOW',
      comment: 'Only reachable from an internal admin tool',
      ...extra,
    });

  it('overrides the severity with the comment and reports the old and new severity', async () => {
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockResolvedValueOnce({
        vulnerabilitiesSeverityOverride: { vulnerabilities: [vuln('LOW')], errors: [] },
      });

    const result = await update();

    expect(mockClient.request.mock.calls).toEqual([
      [GET_VULN, { id: VULN_GID }],
      [
        OVERRIDE_VULN_SEVERITY,
        { id: VULN_GID, severity: 'LOW', comment: 'Only reachable from an internal admin tool' },
      ],
    ]);
    expect(result).toEqual({
      previous_severity: 'HIGH',
      severity: 'LOW',
      vulnerability: expect.objectContaining({ id: '5', severity: 'LOW' }),
    });
  });

  // GitLab 17.9 writes nothing for an unchanged severity and later releases only add the
  // comment, so the call is refused rather than reported as a change.
  it('refuses a severity the vulnerability already has without writing', async () => {
    mockClient.request.mockResolvedValueOnce({ vulnerability: vuln('LOW') });
    await expect(update()).rejects.toThrow(
      'Vulnerability 5 already has severity LOW. Nothing was changed',
    );
    expect(docs()).toEqual([GET_VULN]);
  });

  it('refuses a vulnerability the caller cannot read without writing', async () => {
    mockClient.request.mockResolvedValueOnce({ vulnerability: null });
    await expect(update()).rejects.toThrow('Vulnerability 5 not found or not accessible');
    expect(docs()).toEqual([GET_VULN]);
  });

  it('refuses before any request when the schema has no severity override', async () => {
    mockSupports.mockImplementation(
      (type, field) => !(type === 'Mutation' && field === 'vulnerabilitiesSeverityOverride'),
    );
    await expect(update()).rejects.toThrow(
      'no vulnerabilitiesSeverityOverride mutation in its GraphQL schema',
    );
    expect(mockClient.request).not.toHaveBeenCalled();
  });

  it.each([
    ['a blank comment', { comment: '   ' }],
    ['no comment', { comment: undefined }],
    ['a comment over 50,000 characters', { comment: 'x'.repeat(50_001) }],
    ['an unknown severity', { severity: 'SEVERE' }],
  ])('rejects %s before any request', async (_case, extra) => {
    await expect(update(extra)).rejects.toThrow();
    expect(mockClient.request).not.toHaveBeenCalled();
  });

  it('surfaces the errors GitLab reports in the payload', async () => {
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockResolvedValueOnce({
        vulnerabilitiesSeverityOverride: {
          vulnerabilities: [],
          errors: ['Could not modify vulnerabilities'],
        },
      });
    await expect(update()).rejects.toThrow(
      'GitLab did not change the severity of vulnerability 5: Could not modify vulnerabilities',
    );
  });

  it('reports a request GitLab did not run as nothing changed', async () => {
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockRejectedValueOnce(new GraphQLResponseError(['Variable $comment is invalid'], null));
    await expect(update()).rejects.toThrow(
      'GitLab rejected the severity change: GraphQL errors: Variable $comment is invalid. Nothing was changed',
    );
  });

  // A field error comes with data: GitLab ran the mutation, so the outcome is not assumed.
  it.each([
    [true, 'It refuses the change when access is denied. Check its severity'],
    [false, 'or while the vulnerability_severity_override feature flag is off'],
  ])('reports a refused mutation as unconfirmed (17.11 or later: %s)', async (recent, expected) => {
    mockAtLeast.mockReturnValue(recent);
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockRejectedValueOnce(
        new GraphQLResponseError(
          ['The resource that you are attempting to access does not exist'],
          { vulnerabilitiesSeverityOverride: null },
        ),
      );
    await expect(update()).rejects.toThrow(expected);
    expect(mockAtLeast).toHaveBeenCalledWith('17.11');
  });

  it('reports a missing payload as unconfirmed', async () => {
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockResolvedValueOnce({ vulnerabilitiesSeverityOverride: null });
    await expect(update()).rejects.toThrow(
      'GitLab returned no result for the severity change of vulnerability 5',
    );
  });

  it('fails when GitLab does not return the vulnerability after the change', async () => {
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockResolvedValueOnce({
        vulnerabilitiesSeverityOverride: { vulnerabilities: [null], errors: [] },
      });
    await expect(update()).rejects.toThrow(
      'GitLab did not return vulnerability 5 after the severity change',
    );
  });

  it.each([
    ['HIGH', 'it is HIGH, not LOW'],
    [null, 'it is unknown, not LOW'],
  ])('fails when the returned severity is %s instead of the requested one', async (got, text) => {
    mockClient.request
      .mockResolvedValueOnce({ vulnerability: vuln('HIGH') })
      .mockResolvedValueOnce({
        vulnerabilitiesSeverityOverride: {
          vulnerabilities: [{ ...vuln('LOW'), severity: got }],
          errors: [],
        },
      });
    await expect(update()).rejects.toThrow(
      `GitLab did not change the severity of vulnerability 5: ${text}`,
    );
  });
});

describe('manage_vulnerability create_issue', () => {
  const create = (projectId = 'security/triage') =>
    manage({ action: 'create_issue', vulnerability_id: 5, project_id: projectId });
  const ISSUE_PROJECT_GID = 'gid://gitlab/Project/9';
  const targets = (overrides: Record<string, unknown> = {}) => ({
    vulnerability: { id: VULN_GID, userPermissions: { adminVulnerabilityIssueLink: true } },
    project: {
      id: ISSUE_PROJECT_GID,
      fullPath: 'security/triage',
      userPermissions: { createIssue: true },
    },
    ...overrides,
  });
  const issue = (related: unknown = { nodes: [{ id: VULN_GID }] }) => ({
    id: 'gid://gitlab/Issue/77',
    iid: '12',
    title: 'Investigate vulnerabilities',
    confidential: true,
    webUrl: 'https://gitlab.example.com/security/triage/-/issues/12',
    reference: 'security/triage#12',
    relatedVulnerabilities: related,
  });

  // The vulnerability lives in team/app; the issue goes to the project the caller named.
  it('creates a confidential issue in another project and returns its identity', async () => {
    mockClient.request
      .mockResolvedValueOnce(targets())
      .mockResolvedValueOnce({ vulnerabilitiesCreateIssue: { issue: issue(), errors: [] } });

    const result = await create();

    expect(mockClient.request.mock.calls).toEqual([
      [VULN_ISSUE_TARGETS, { id: VULN_GID, project: 'security/triage' }],
      [CREATE_VULN_ISSUE, { id: VULN_GID, project: ISSUE_PROJECT_GID }],
    ]);
    expect(result).toEqual({
      vulnerability_id: 5,
      issue: {
        id: '77',
        iid: '12',
        title: 'Investigate vulnerabilities',
        confidential: true,
        reference: 'security/triage#12',
        web_url: 'https://gitlab.example.com/security/triage/-/issues/12',
        project: 'security/triage',
      },
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('reads the path of a project named by ID', async () => {
    mockGet.mockResolvedValueOnce({ path_with_namespace: 'security/triage' });
    mockClient.request
      .mockResolvedValueOnce(targets())
      .mockResolvedValueOnce({ vulnerabilitiesCreateIssue: { issue: issue(), errors: [] } });

    await create('9');

    expect(mockGet).toHaveBeenCalledWith('projects/9');
    expect(mockClient.request.mock.calls[0][1]).toEqual({
      id: VULN_GID,
      project: 'security/triage',
    });
  });

  it('keeps warnings GitLab reports next to a linked issue', async () => {
    mockClient.request.mockResolvedValueOnce(targets()).mockResolvedValueOnce({
      vulnerabilitiesCreateIssue: { issue: issue(), errors: ['Link already exists'] },
    });
    await expect(create()).resolves.toMatchObject({ warnings: ['Link already exists'] });
  });

  // GitLab creates the issue before it checks the vulnerability, so every refusal it could
  // make after creating is made here first, and nothing is created.
  it.each([
    [
      'a vulnerability the caller cannot read',
      { vulnerability: null },
      'Vulnerability 5 not found or not accessible. Nothing was created',
    ],
    [
      'a vulnerability the caller may not link issues to',
      { vulnerability: { id: VULN_GID, userPermissions: { adminVulnerabilityIssueLink: false } } },
      'You may not link issues to vulnerability 5. Nothing was created',
    ],
    [
      'a vulnerability without readable permissions',
      { vulnerability: { id: VULN_GID, userPermissions: null } },
      'You may not link issues to vulnerability 5. Nothing was created',
    ],
    [
      'a project the caller cannot see',
      { project: null },
      'Project "security/triage" not found or not accessible. Nothing was created',
    ],
    [
      'a project the caller may not create issues in',
      {
        project: {
          id: ISSUE_PROJECT_GID,
          fullPath: 'security/triage',
          userPermissions: { createIssue: false },
        },
      },
      'You may not create issues in security/triage. Nothing was created',
    ],
  ])('refuses %s before creating anything', async (_case, overrides, message) => {
    mockClient.request.mockResolvedValueOnce(targets(overrides));
    await expect(create()).rejects.toThrow(message);
    expect(docs()).toEqual([VULN_ISSUE_TARGETS]);
  });

  it('refuses before any request when the schema has no issue creation mutation', async () => {
    mockSupports.mockImplementation(
      (type, field) => !(type === 'Mutation' && field === 'vulnerabilitiesCreateIssue'),
    );
    await expect(create()).rejects.toThrow(
      'no vulnerabilitiesCreateIssue mutation in its GraphQL schema',
    );
    expect(mockClient.request).not.toHaveBeenCalled();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('reports a request GitLab did not run as nothing created', async () => {
    mockClient.request
      .mockResolvedValueOnce(targets())
      .mockRejectedValueOnce(new GraphQLResponseError(['Field is not defined'], null));
    await expect(create()).rejects.toThrow(
      'GitLab rejected the issue: GraphQL errors: Field is not defined. Nothing was created',
    );
  });

  // Uncertain outcomes may have left an issue behind: they name where to look and are
  // never retried.
  it.each([
    [
      'a field error after GitLab ran the mutation',
      new GraphQLResponseError(['The resource that you are attempting to access does not exist'], {
        vulnerabilitiesCreateIssue: null,
      }),
    ],
    ['a lost connection', new Error('GraphQL request failed: 502 Bad Gateway')],
    ['a rejection that is not an Error', 'socket hang up'],
  ])('reports %s as uncertain and does not retry', async (_case, error) => {
    mockClient.request.mockResolvedValueOnce(targets()).mockRejectedValueOnce(error);
    await expect(create()).rejects.toThrow(
      'An unlinked confidential issue titled "Investigate vulnerabilities" may have been created in security/triage; check its issues before trying again',
    );
    expect(docs()).toEqual([VULN_ISSUE_TARGETS, CREATE_VULN_ISSUE]);
  });

  it('names the feature flag that refuses the mutation before GitLab 18.0', async () => {
    mockAtLeast.mockReturnValue(false);
    mockClient.request
      .mockResolvedValueOnce(targets())
      .mockRejectedValueOnce(
        new GraphQLResponseError(['not available'], { vulnerabilitiesCreateIssue: null }),
      );
    await expect(create()).rejects.toThrow(
      'new_issue_attachment_from_vulnerability_bulk_action feature flag is off',
    );
    expect(mockAtLeast).toHaveBeenCalledWith('18.0');
  });

  it.each([
    [
      ['Could not create issue links'],
      'vulnerability 5: Could not create issue links. An unlinked',
    ],
    [[], 'vulnerability 5. An unlinked'],
  ])('reports %j without an issue as a possibly unlinked issue', async (errors, text) => {
    mockClient.request.mockResolvedValueOnce(targets()).mockResolvedValueOnce({
      vulnerabilitiesCreateIssue: { issue: null, errors },
    });
    await expect(create()).rejects.toThrow(`GitLab did not link an issue to ${text}`);
  });

  it('reports a missing payload as uncertain', async () => {
    mockClient.request
      .mockResolvedValueOnce(targets())
      .mockResolvedValueOnce({ vulnerabilitiesCreateIssue: null });
    await expect(create()).rejects.toThrow(
      'GitLab returned no result for the issue of vulnerability 5. An unlinked confidential issue',
    );
  });

  it.each([
    ['another vulnerability', { nodes: [{ id: 'gid://gitlab/Vulnerability/6' }] }],
    ['no readable vulnerabilities', null],
  ])('names the created issue when it is linked to %s', async (_case, related) => {
    mockClient.request.mockResolvedValueOnce(targets()).mockResolvedValueOnce({
      vulnerabilitiesCreateIssue: { issue: issue(related), errors: [] },
    });
    await expect(create()).rejects.toThrow(
      'GitLab created issue security/triage#12 (https://gitlab.example.com/security/triage/-/issues/12) but does not show it linked to vulnerability 5. Link it before creating another',
    );
  });

  it('names an unlinked issue by its IID and project when GitLab omits its reference', async () => {
    mockClient.request.mockResolvedValueOnce(targets()).mockResolvedValueOnce({
      vulnerabilitiesCreateIssue: {
        issue: { ...issue({ nodes: [] }), reference: null, webUrl: null },
        errors: [],
      },
    });
    await expect(create()).rejects.toThrow(
      'GitLab created issue #12 (security/triage) but does not show it linked to vulnerability 5',
    );
  });
});

describe('manage_vulnerability requirements', () => {
  it('needs GitLab 17.9 for the severity override and linked issues only', () => {
    const requirements = securityToolRegistry.get('manage_vulnerability')!.requirements!;
    expect(requirements.default).toEqual({ tier: 'ultimate', notes: 'Vulnerability Management' });
    expect(requirements.actions).toEqual({
      update_severity: expect.objectContaining({ tier: 'ultimate', minVersion: '17.9' }),
      create_issue: expect.objectContaining({ tier: 'ultimate', minVersion: '17.9' }),
    });
  });
});
