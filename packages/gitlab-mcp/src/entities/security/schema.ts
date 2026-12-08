import { z } from 'zod';
import { flexibleBoolean, requiredId } from '../utils';
import { SEVERITY_LEVELS, vulnerabilityIdField } from './schema-readonly';

// ============================================================================
// manage_vulnerability - CQRS Command Tool (discriminated union schema)
// Actions: dismiss, confirm, resolve, revert, update_severity, create_issue
//
// Drives the vulnerability state machine via the GitLab GraphQL mutations
// (vulnerabilityDismiss / Confirm / Resolve / RevertToDetected), overrides severity
// and creates linked remediation issues. Ultimate tier. Gated behind USE_SECURITY.
// ============================================================================

// --- Action: dismiss ---
const DismissSchema = z.object({
  action: z
    .literal('dismiss')
    .describe(
      'Dismiss a vulnerability (e.g. false positive), optionally with a reason and comment',
    ),
  vulnerability_id: vulnerabilityIdField,
  comment: z.string().optional().describe('Free-text justification for the dismissal.'),
  dismissal_reason: z
    .enum([
      'ACCEPTABLE_RISK',
      'FALSE_POSITIVE',
      'MITIGATING_CONTROL',
      'USED_IN_TESTS',
      'NOT_APPLICABLE',
    ])
    .optional()
    .describe('Structured dismissal reason.'),
});

// --- Action: confirm ---
const ConfirmSchema = z.object({
  action: z.literal('confirm').describe('Confirm a vulnerability as a genuine finding'),
  vulnerability_id: vulnerabilityIdField,
});

// --- Action: resolve ---
const ResolveSchema = z.object({
  action: z.literal('resolve').describe('Mark a vulnerability as resolved'),
  vulnerability_id: vulnerabilityIdField,
});

// --- Action: revert ---
const RevertSchema = z.object({
  action: z
    .literal('revert')
    .describe('Revert a vulnerability back to the detected state (un-dismiss / un-resolve)'),
  vulnerability_id: vulnerabilityIdField,
});

// --- Action: update_severity ---
const UpdateSeveritySchema = z.object({
  action: z
    .literal('update_severity')
    .describe('Override the severity of a vulnerability; GitLab records the reason on it'),
  vulnerability_id: vulnerabilityIdField,
  severity: z.enum(SEVERITY_LEVELS).describe('New severity of the vulnerability.'),
  comment: z
    .string()
    .trim()
    .min(1)
    .max(50_000)
    .describe('Why the severity changes (required, at most 50,000 characters).'),
});

// --- Action: create_issue ---
const CreateIssueSchema = z.object({
  action: z
    .literal('create_issue')
    .describe(
      'Create a confidential issue in a project and link it to the vulnerability. GitLab gives the issue a generic title, so the finding details stay out of it',
    ),
  vulnerability_id: vulnerabilityIdField,
  project_id: requiredId.describe(
    "Project to create the issue in (path or ID). It may differ from the vulnerability's project.",
  ),
});

// --- Discriminated union combining all actions ---
export const ManageVulnerabilitySchema = z.discriminatedUnion('action', [
  DismissSchema,
  ConfirmSchema,
  ResolveSchema,
  RevertSchema,
  UpdateSeveritySchema,
  CreateIssueSchema,
]);

export type ManageVulnerabilityInput = z.infer<typeof ManageVulnerabilitySchema>;

// ============================================================================
// manage_scan_profile - CQRS Command Tool
// Actions: attach
// ============================================================================

/**
 * Scan types whose GitLab-provided profile adds a scanner job to the project's pipelines.
 * Flow-backed (business logic, SkillGuard), remediation and triage profiles start AI
 * agents rather than a scanner, so they are left out.
 */
export const DEFENSIVE_SCAN_TYPES = [
  'sast',
  'secret_detection',
  'container_scanning',
  'dependency_scanning',
] as const;

const AttachScanProfileSchema = z.object({
  action: z
    .literal('attach')
    .describe(
      "Attach GitLab's default scan profile of a scan type to one project and report the project's profiles afterwards",
    ),
  project_id: requiredId.describe('Project ID or path (e.g., "group/project" or "123").'),
  scan_type: z
    .enum(DEFENSIVE_SCAN_TYPES)
    .describe(
      "Scan type whose GitLab-provided profile to attach (GitLab's default for that type).",
    ),
  replace_existing: flexibleBoolean
    .optional()
    .default(false)
    .describe(
      "Remove the project's other profiles of the same scan type. Default false: they stay attached next to the new one.",
    ),
});

export const ManageScanProfileSchema = z.discriminatedUnion('action', [AttachScanProfileSchema]);

export type ManageScanProfileInput = z.infer<typeof ManageScanProfileSchema>;
