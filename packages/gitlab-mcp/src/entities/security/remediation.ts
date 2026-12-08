import { GraphQLResponseError, type GraphQLClient } from '../../graphql/client';
import {
  CREATE_VULN_ISSUE,
  GET_VULN,
  OVERRIDE_VULN_SEVERITY,
  VULN_ISSUE_TARGETS,
  type CreatedVulnIssue,
} from '../../graphql/vulnerabilities';
import { cleanGidsFromObject, extractSimpleId } from '../../utils/idConversion';
import { graphqlSupports, instanceAtLeast } from '../instance-version';
import { projectPath } from './project-path';
import type { ManageVulnerabilityInput } from './schema';

type UpdateSeverityInput = Extract<ManageVulnerabilityInput, { action: 'update_severity' }>;
type CreateIssueInput = Extract<ManageVulnerabilityInput, { action: 'create_issue' }>;

export const vulnerabilityGid = (id: number): string => `gid://gitlab/Vulnerability/${id}`;

/** Errors without data: GitLab rejected the request before running it. */
const notRun = (error: unknown): error is GraphQLResponseError =>
  error instanceof GraphQLResponseError && error.data == null;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Both mutations are 17.9 experiments, so the schema, not only the release, decides. */
function assertMutation(name: string, nothing: string): void {
  if (!graphqlSupports('Mutation', name)) {
    throw new Error(
      `This GitLab instance has no ${name} mutation in its GraphQL schema (it needs GitLab 17.9 or later). ${nothing}`,
    );
  }
}

/**
 * Override a vulnerability's severity with a recorded reason, then check that GitLab holds
 * the new severity. A severity the vulnerability already has is refused: GitLab 17.9 would
 * change nothing, while later releases only add the comment.
 */
export async function updateSeverity(client: GraphQLClient, input: UpdateSeverityInput) {
  const id = vulnerabilityGid(input.vulnerability_id);
  const label = `vulnerability ${input.vulnerability_id}`;
  assertMutation('vulnerabilitiesSeverityOverride', 'Nothing was changed');

  const before = (await client.request(GET_VULN, { id })).vulnerability;
  if (!before) {
    throw new Error(`Vulnerability ${input.vulnerability_id} not found or not accessible`);
  }
  if (before.severity === input.severity) {
    throw new Error(
      `Vulnerability ${input.vulnerability_id} already has severity ${input.severity}. Nothing was changed`,
    );
  }

  let payload;
  try {
    payload = (
      await client.request(OVERRIDE_VULN_SEVERITY, {
        id,
        severity: input.severity,
        comment: input.comment,
      })
    ).vulnerabilitiesSeverityOverride;
  } catch (error) {
    if (notRun(error)) {
      throw new Error(
        `GitLab rejected the severity change: ${messageOf(error)}. Nothing was changed`,
        { cause: error },
      );
    }
    // GitLab refuses an unauthorized change before writing, and 17.9 and 17.10 also refuse
    // it while the vulnerability_severity_override flag is off (on by default from 17.11).
    const flag = instanceAtLeast('17.11')
      ? ''
      : ' or while the vulnerability_severity_override feature flag is off';
    throw new Error(
      `GitLab did not confirm the severity change of ${label} (${messageOf(error)}). It refuses the change when access is denied${flag}. Check its severity before trying again`,
      { cause: error },
    );
  }
  if (!payload) {
    throw new Error(
      `GitLab returned no result for the severity change of ${label}. Check its severity before trying again`,
    );
  }
  if (payload.errors.length > 0) {
    throw new Error(`GitLab did not change the severity of ${label}: ${payload.errors.join(', ')}`);
  }
  const after = payload.vulnerabilities?.find((node) => node?.id === id);
  if (!after) {
    throw new Error(
      `GitLab did not return ${label} after the severity change. Check its severity before trying again`,
    );
  }
  if (after.severity !== input.severity) {
    throw new Error(
      `GitLab did not change the severity of ${label}: it is ${after.severity ?? 'unknown'}, not ${input.severity}`,
    );
  }
  return {
    previous_severity: before.severity,
    severity: after.severity,
    vulnerability: cleanGidsFromObject(after),
  };
}

// The ID is the issue's work item ID, which manage_work_item and browse_work_items take.
const describeIssue = (issue: CreatedVulnIssue, project: string) => ({
  id: extractSimpleId(issue.id),
  iid: issue.iid,
  title: issue.title,
  confidential: issue.confidential,
  reference: issue.reference,
  web_url: issue.webUrl,
  project,
});

/**
 * Create an issue in a project and link it to the vulnerability. GitLab creates the issue
 * before it checks the link, so the permissions are read first and nothing is created
 * when either is missing; an uncertain outcome is reported, never retried.
 */
export async function createIssue(client: GraphQLClient, input: CreateIssueInput) {
  const id = vulnerabilityGid(input.vulnerability_id);
  const label = `vulnerability ${input.vulnerability_id}`;
  assertMutation('vulnerabilitiesCreateIssue', 'Nothing was created');

  const path = await projectPath(input.project_id);
  const targets = await client.request(VULN_ISSUE_TARGETS, { id, project: path });
  if (!targets.vulnerability) {
    throw new Error(
      `Vulnerability ${input.vulnerability_id} not found or not accessible. Nothing was created`,
    );
  }
  if (targets.vulnerability.userPermissions?.adminVulnerabilityIssueLink !== true) {
    throw new Error(`You may not link issues to ${label}. Nothing was created`);
  }
  if (!targets.project) {
    throw new Error(
      `Project "${input.project_id}" not found or not accessible. Nothing was created`,
    );
  }
  const project = targets.project.fullPath;
  if (targets.project.userPermissions?.createIssue !== true) {
    throw new Error(`You may not create issues in ${project}. Nothing was created`);
  }

  // A confidential issue titled "Investigate vulnerabilities" is what GitLab creates.
  const orphan = `An unlinked confidential issue titled "Investigate vulnerabilities" may have been created in ${project}; check its issues before trying again`;
  let payload;
  try {
    payload = (await client.request(CREATE_VULN_ISSUE, { id, project: targets.project.id }))
      .vulnerabilitiesCreateIssue;
  } catch (error) {
    if (notRun(error)) {
      throw new Error(`GitLab rejected the issue: ${messageOf(error)}. Nothing was created`, {
        cause: error,
      });
    }
    // Before 18.0 the new_issue_attachment_from_vulnerability_bulk_action flag is off by
    // default, and GitLab then refuses the mutation before creating anything.
    const flag = instanceAtLeast('18.0')
      ? ''
      : '. GitLab also refuses it while the new_issue_attachment_from_vulnerability_bulk_action feature flag is off';
    throw new Error(
      `GitLab did not confirm an issue for ${label} (${messageOf(error)}). ${orphan}${flag}`,
      { cause: error },
    );
  }
  if (!payload) {
    throw new Error(`GitLab returned no result for the issue of ${label}. ${orphan}`);
  }
  const { issue } = payload;
  if (!issue) {
    const reason = payload.errors.length > 0 ? `: ${payload.errors.join(', ')}` : '';
    throw new Error(`GitLab did not link an issue to ${label}${reason}. ${orphan}`);
  }
  const created = describeIssue(issue, project);
  const linked = issue.relatedVulnerabilities?.nodes?.some((node) => node?.id === id) === true;
  if (!linked) {
    throw new Error(
      `GitLab created issue ${created.reference ?? '#' + issue.iid} (${created.web_url ?? project}) but does not show it linked to ${label}. Link it before creating another`,
    );
  }
  return {
    vulnerability_id: input.vulnerability_id,
    issue: created,
    ...(payload.errors.length > 0 && { warnings: payload.errors }),
  };
}
