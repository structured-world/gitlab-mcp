import * as z from 'zod';
import { BrowseVulnerabilitiesSchema } from './schema-readonly';
import { ManageScanProfileSchema, ManageVulnerabilitySchema } from './schema';
import { attachScanProfile } from './scan-profiles';
import { createIssue, updateSeverity, vulnerabilityGid } from './remediation';
import { ToolRegistry, EnhancedToolDefinition } from '../../types';
import { assertActionAllowed } from '../utils';
import { ConnectionManager } from '../../services/ConnectionManager';
import { cleanGidsFromObject } from '../../utils/idConversion';
import { getGitLabApiUrlFromContext } from '../../oauth/token-context';
import {
  LIST_PROJECT_VULNS,
  LIST_GROUP_VULNS,
  LIST_INSTANCE_VULNS,
  GET_VULN,
  DISMISS_VULN,
  CONFIRM_VULN,
  RESOLVE_VULN,
  REVERT_VULN,
  type VulnListVars,
} from '../../graphql/vulnerabilities';

// Vulnerability Management is Ultimate-tier; the capability gate hides the tool on
// lower tiers.
const ULTIMATE_REQ = { tier: 'ultimate', notes: 'Vulnerability Management' } as const;

/** Build the shared GraphQL list filter variables from the parsed input. */
function listVars(input: {
  state?: string[];
  severity?: string[];
  report_type?: string[];
  sort?: string;
  first?: number;
  after?: string;
}): VulnListVars {
  return {
    state: input.state ?? null,
    severity: input.severity ?? null,
    reportType: input.report_type ?? null,
    sort: input.sort ?? null,
    first: input.first ?? 20,
    after: input.after ?? null,
  };
}

/**
 * Unwrap a mutation payload: surface a non-empty `errors` array as an error, treat
 * a null payload as an error too (rather than silently returning undefined), and
 * return the cleaned vulnerability on success.
 */
function unwrapVuln(
  payload: { vulnerability: unknown; errors: string[] } | null | undefined,
): unknown {
  if (!payload) {
    throw new Error('GitLab API error: empty mutation response');
  }
  if (payload.errors.length > 0) {
    throw new Error(`GitLab API error: ${payload.errors.join(', ')}`);
  }
  return cleanGidsFromObject(payload.vulnerability);
}

/**
 * Security tools registry - 3 CQRS tools.
 *
 * browse_vulnerabilities (Query): list (project/group/instance), get
 * manage_vulnerability (Command): dismiss, confirm, resolve, revert, update_severity, create_issue
 * manage_scan_profile (Command): attach
 *
 * Backed by the GitLab GraphQL API. Gated behind USE_SECURITY. Ultimate tier - the
 * capability gate returns a clear error on Free/Premium.
 */
export const securityToolRegistry: ToolRegistry = new Map<string, EnhancedToolDefinition>([
  // ============================================================================
  // browse_vulnerabilities - CQRS Query Tool
  // ============================================================================
  [
    'browse_vulnerabilities',
    {
      name: 'browse_vulnerabilities',
      projectableActions: ['list'],
      description:
        'Inspect security vulnerabilities (Ultimate). Actions: list (a project, a group, or the whole instance when neither id is given; filter by state, severity, report_type), get (a single vulnerability by ID with full detail). Related: manage_vulnerability to triage findings, override their severity or create linked issues.',
      inputSchema: z.toJSONSchema(BrowseVulnerabilitiesSchema),
      requirements: { default: ULTIMATE_REQ },
      gate: { envVar: 'USE_SECURITY', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = BrowseVulnerabilitiesSchema.parse(args);
        assertActionAllowed('browse_vulnerabilities', input.action);

        const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());

        switch (input.action) {
          case 'list': {
            if (input.project_id) {
              const res = await client.request(LIST_PROJECT_VULNS, {
                fullPath: input.project_id,
                ...listVars(input),
              });
              if (!res.project) {
                throw new Error(`Project "${input.project_id}" not found or not accessible`);
              }
              return cleanGidsFromObject(res.project.vulnerabilities ?? { nodes: [] });
            }

            if (input.group_id) {
              const res = await client.request(LIST_GROUP_VULNS, {
                fullPath: input.group_id,
                ...listVars(input),
              });
              if (!res.group) {
                throw new Error(`Group "${input.group_id}" not found or not accessible`);
              }
              return cleanGidsFromObject(res.group.vulnerabilities ?? { nodes: [] });
            }

            const res = await client.request(LIST_INSTANCE_VULNS, {
              projectId: null,
              ...listVars(input),
            });
            return cleanGidsFromObject(res.vulnerabilities ?? { nodes: [] });
          }

          case 'get': {
            const res = await client.request(GET_VULN, {
              id: vulnerabilityGid(input.vulnerability_id),
            });
            if (!res.vulnerability) {
              throw new Error(`Vulnerability ${input.vulnerability_id} not found`);
            }
            return cleanGidsFromObject(res.vulnerability);
          }

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],

  // ============================================================================
  // manage_vulnerability - CQRS Command Tool
  // ============================================================================
  [
    'manage_vulnerability',
    {
      name: 'manage_vulnerability',
      description:
        'Triage vulnerabilities (Ultimate). Actions: dismiss (with optional dismissal_reason + comment), confirm (genuine finding), resolve (fixed), revert (back to detected), update_severity (override the severity with a required comment), create_issue (a confidential issue in project_id linked to the finding; never retried, a failure says whether an issue may exist). Related: browse_vulnerabilities to discover vulnerability IDs.',
      inputSchema: z.toJSONSchema(ManageVulnerabilitySchema),
      requirements: {
        default: ULTIMATE_REQ,
        // vulnerabilitiesSeverityOverride and vulnerabilitiesCreateIssue appeared in 17.9.
        actions: {
          update_severity: { ...ULTIMATE_REQ, minVersion: '17.9' },
          create_issue: { ...ULTIMATE_REQ, minVersion: '17.9' },
        },
      },
      gate: { envVar: 'USE_SECURITY', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = ManageVulnerabilitySchema.parse(args);
        assertActionAllowed('manage_vulnerability', input.action);

        const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
        const id = vulnerabilityGid(input.vulnerability_id);

        switch (input.action) {
          case 'dismiss': {
            const res = await client.request(DISMISS_VULN, {
              id,
              comment: input.comment ?? null,
              dismissalReason: input.dismissal_reason ?? null,
            });
            return unwrapVuln(res.vulnerabilityDismiss);
          }

          case 'confirm': {
            const res = await client.request(CONFIRM_VULN, { id });
            return unwrapVuln(res.vulnerabilityConfirm);
          }

          case 'resolve': {
            const res = await client.request(RESOLVE_VULN, { id });
            return unwrapVuln(res.vulnerabilityResolve);
          }

          case 'revert': {
            const res = await client.request(REVERT_VULN, { id });
            return unwrapVuln(res.vulnerabilityRevertToDetected);
          }

          case 'update_severity':
            return updateSeverity(client, input);

          case 'create_issue':
            return createIssue(client, input);

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],

  // ============================================================================
  // manage_scan_profile - CQRS Command Tool
  // ============================================================================
  [
    'manage_scan_profile',
    {
      name: 'manage_scan_profile',
      description:
        "Configure security scanning of a project (Ultimate). Actions: attach (add GitLab's default scan profile of a scan type to one project; other profiles of that type stay unless replace_existing is set; returns the project's profiles as GitLab holds them). Related: browse_vulnerabilities for findings.",
      inputSchema: z.toJSONSchema(ManageScanProfileSchema),
      // The attach and detach mutations and the profile fields read here appeared in 18.9.
      requirements: {
        default: { tier: 'ultimate', minVersion: '18.9', notes: 'Security scan profiles' },
      },
      gate: { envVar: 'USE_SECURITY', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = ManageScanProfileSchema.parse(args);
        assertActionAllowed('manage_scan_profile', input.action);
        const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
        return attachScanProfile(client, input);
      },
    },
  ],
]);

/** Read-only tool names from the registry (for read-only mode filtering). */
export function getSecurityReadOnlyToolNames(): string[] {
  return ['browse_vulnerabilities'];
}
