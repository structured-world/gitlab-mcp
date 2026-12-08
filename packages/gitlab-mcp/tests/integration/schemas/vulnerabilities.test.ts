/**
 * Vulnerabilities Schema Integration Tests
 *
 * Backed by the GitLab GraphQL Vulnerability API (Ultimate). Schema validation
 * always runs. The end-to-end list checks are tier-gated via
 * describeIfTier('ultimate', ...) and run read-only against a test/ project, group,
 * and the instance. State mutations (dismiss/confirm/resolve/revert) are NOT run
 * here: they would permanently alter real finding state. The severity override and
 * linked issue checks run on a finding the suite creates in its own test/ project.
 */

import { BrowseVulnerabilitiesSchema } from '../../../src/entities/security/schema-readonly';
import { ManageVulnerabilitySchema } from '../../../src/entities/security/schema';
import {
  IntegrationTestHelper,
  initIntegrationHelper,
  findTestProjectPath,
} from '../helpers/registry-helper';
import { describeIfTier } from '../../setup/tierGate';
import { getTestData } from '../../setup/testConfig';
import { ConnectionManager } from '../../../src/services/ConnectionManager';
import { gql } from 'graphql-tag';
import { z } from 'zod';

interface VulnConnection {
  nodes: { id: number }[];
}

// A manually reported finding (vulnerabilityCreate, present in 16.0), so the suite does not
// depend on a scanner having run.
const CREATE_TEST_VULNERABILITY = gql`
  mutation CreateTestVulnerability($project: ProjectID!) {
    vulnerabilityCreate(
      input: {
        project: $project
        name: "Integration test finding"
        description: "Created by the vulnerability integration tests"
        severity: HIGH
        scanner: {
          id: "gitlab-mcp-tests"
          name: "gitlab-mcp tests"
          url: "https://example.com/scanner"
          version: "1.0"
        }
        identifiers: [{ name: "CWE-89", url: "https://cwe.mitre.org/data/definitions/89.html" }]
      }
    ) {
      vulnerability {
        id
      }
      errors
    }
  }
`;
const CreatedVulnerability = z.object({
  vulnerabilityCreate: z.object({
    vulnerability: z.object({ id: z.string() }).nullable(),
    errors: z.array(z.string()),
  }),
});
const Vulnerability = z.looseObject({ severity: z.string() });
const SeverityChange = z.object({
  previous_severity: z.string(),
  severity: z.string(),
  vulnerability: Vulnerability,
});
const LinkedIssue = z.object({
  vulnerability_id: z.number(),
  issue: z.object({
    id: z.string(),
    iid: z.string(),
    title: z.string().nullable(),
    confidential: z.boolean().nullable(),
    reference: z.string().nullable(),
    web_url: z.string().nullable(),
    project: z.string(),
  }),
});

describe('Vulnerabilities Schema - GitLab Integration', () => {
  describe('schema validation', () => {
    it('validates browse_vulnerabilities actions', () => {
      for (const params of [
        { action: 'list' },
        { action: 'list', project_id: 'g/p', state: ['DETECTED'], severity: ['CRITICAL'] },
        { action: 'list', group_id: 'g', report_type: ['SAST'], sort: 'severity_desc' },
        { action: 'get', vulnerability_id: 1 },
      ]) {
        expect(BrowseVulnerabilitiesSchema.safeParse(params).success).toBe(true);
      }
    });

    it('validates manage_vulnerability actions', () => {
      for (const params of [
        { action: 'dismiss', vulnerability_id: 1, dismissal_reason: 'FALSE_POSITIVE' },
        { action: 'confirm', vulnerability_id: 1 },
        { action: 'resolve', vulnerability_id: 1 },
        { action: 'revert', vulnerability_id: 1 },
        { action: 'update_severity', vulnerability_id: 1, severity: 'LOW', comment: 'internal' },
        { action: 'create_issue', vulnerability_id: 1, project_id: 'g/p' },
      ]) {
        expect(ManageVulnerabilitySchema.safeParse(params).success).toBe(true);
      }
    });

    it('requires a comment for a severity change and a project for an issue', () => {
      for (const params of [
        { action: 'update_severity', vulnerability_id: 1, severity: 'LOW' },
        { action: 'update_severity', vulnerability_id: 1, severity: 'LOW', comment: ' ' },
        { action: 'create_issue', vulnerability_id: 1 },
      ]) {
        expect(ManageVulnerabilitySchema.safeParse(params).success).toBe(false);
      }
    });

    it('rejects an invalid severity filter', () => {
      const result = BrowseVulnerabilitiesSchema.safeParse({
        action: 'list',
        severity: ['SUPER_BAD'],
      });
      expect(result.success).toBe(false);
    });

    it('rejects list with both project_id and group_id', () => {
      const result = BrowseVulnerabilitiesSchema.safeParse({
        action: 'list',
        project_id: 'g/p',
        group_id: 'g',
      });
      expect(result.success).toBe(false);
    });
  });

  describeIfTier('ultimate', 'vulnerabilities (end-to-end, Ultimate)', () => {
    let helper: IntegrationTestHelper;
    let testProjectPath: string | undefined;

    beforeAll(async () => {
      helper = await initIntegrationHelper();
      testProjectPath = await findTestProjectPath(helper);
    });

    /** Run a list scope and assert it returns a (possibly empty) node array. */
    const expectListNodes = async (
      scope: Record<string, unknown>,
      label: string,
    ): Promise<void> => {
      const result = (await helper.executeTool('browse_vulnerabilities', {
        action: 'list',
        first: 5,
        ...scope,
      })) as VulnConnection;
      expect(Array.isArray(result.nodes)).toBe(true);
      console.log(`  ${label} has ${result.nodes.length} vulnerabilities`);
    };

    it('lists project vulnerabilities (possibly empty) for a test project', async () => {
      if (!testProjectPath) {
        console.log('No test/ project available; skipping project vulnerabilities list');
        return;
      }
      await expectListNodes({ project_id: testProjectPath }, testProjectPath);
    });

    it('lists group vulnerabilities for the test group', async () => {
      if (!testProjectPath) {
        console.log('No test/ project available; skipping group vulnerabilities list');
        return;
      }
      const groupPath = testProjectPath.split('/')[0];
      await expectListNodes({ group_id: groupPath }, `group ${groupPath}`);
    });

    it('lists instance vulnerabilities or reports lack of access', async () => {
      try {
        await expectListNodes({}, 'instance-wide');
      } catch (error) {
        console.log(`  instance list not available: ${(error as Error).message}`);
      }
    });
  });

  // The suite creates its own finding in the suite-owned test/ project, which is removed with
  // that project, and deletes the issues it creates.
  describeIfTier('ultimate', 'severity override and linked issues (end-to-end, Ultimate)', () => {
    let helper: IntegrationTestHelper;
    let project: string;
    let vulnerabilityId: number;
    const issues: string[] = [];
    const manage = (args: Record<string, unknown>) =>
      helper.executeTool('manage_vulnerability', args);

    beforeAll(async () => {
      const data = getTestData();
      if (!data.project?.path_with_namespace?.startsWith('test/')) {
        throw new Error('These tests require the suite-owned project under test/');
      }
      project = data.project.path_with_namespace;
      helper = await initIntegrationHelper();
      const created = CreatedVulnerability.parse(
        await ConnectionManager.getInstance()
          .getClient()
          .request(CREATE_TEST_VULNERABILITY, {
            project: `gid://gitlab/Project/${data.project.id}`,
          }),
      ).vulnerabilityCreate;
      if (created.errors.length > 0 || !created.vulnerability) {
        throw new Error(`Could not create the test vulnerability: ${created.errors.join(', ')}`);
      }
      vulnerabilityId = Number(created.vulnerability.id.split('/').pop());
    });

    afterAll(async () => {
      for (const id of issues)
        await helper.executeTool('manage_work_item', { action: 'delete', id });
    });

    it('overrides the severity and refuses the severity it already has', async () => {
      const changed = SeverityChange.parse(
        await manage({
          action: 'update_severity',
          vulnerability_id: vulnerabilityId,
          severity: 'LOW',
          comment: 'Only reachable from an internal admin tool',
        }),
      );
      expect(changed).toMatchObject({ previous_severity: 'HIGH', severity: 'LOW' });
      const read = Vulnerability.parse(
        await helper.executeTool('browse_vulnerabilities', {
          action: 'get',
          vulnerability_id: vulnerabilityId,
        }),
      );
      expect(read.severity).toBe('LOW');

      await expect(
        manage({
          action: 'update_severity',
          vulnerability_id: vulnerabilityId,
          severity: 'LOW',
          comment: 'Again',
        }),
      ).rejects.toThrow('already has severity LOW. Nothing was changed');
    });

    it('creates a confidential issue linked to the finding', async () => {
      const result = LinkedIssue.parse(
        await manage({
          action: 'create_issue',
          vulnerability_id: vulnerabilityId,
          project_id: project,
        }),
      );
      issues.push(result.issue.id);
      expect(result.issue).toMatchObject({ confidential: true, project });
      expect(result.issue.reference).toContain(`${project}#`);
    });

    it('refuses an issue in a project the caller cannot see without creating anything', async () => {
      await expect(
        manage({
          action: 'create_issue',
          vulnerability_id: vulnerabilityId,
          project_id: 'test/no-such-project-for-vulnerability-issues',
        }),
      ).rejects.toThrow('not found or not accessible. Nothing was created');
    });
  });
});
