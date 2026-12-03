/**
 * Context Management Integration Tests
 *
 * Tests the manage_context tool with a real GitLab API: what the connection shows about its
 * account, and that nothing can be changed for one chat.
 */

import { IntegrationTestHelper } from '../helpers/registry-helper';
import { ContextManager } from '../../../src/entities/context/context-manager';
import { ManageContextSchema } from '../../../src/entities/context/schema';

describe('manage_context Integration Tests', () => {
  let helper: IntegrationTestHelper;

  beforeAll(async () => {
    const GITLAB_TOKEN = process.env.GITLAB_TOKEN;
    if (!GITLAB_TOKEN) {
      throw new Error('GITLAB_TOKEN environment variable is required');
    }

    helper = new IntegrationTestHelper();
    await helper.initialize();
    console.log('Integration test helper initialized for context testing');
  });

  beforeEach(() => {
    // Reset context manager before each test
    ContextManager.resetInstance();
  });

  describe('action: whoami', () => {
    it('reports admin elevation from the session probe', async () => {
      const input = { action: 'whoami' };
      expect(ManageContextSchema.safeParse(input).success).toBe(true);

      const result = (await helper.executeTool('manage_context', input)) as {
        user: { isAdmin?: boolean; adminModeActive?: boolean } | null;
        warnings: string[];
      };

      expect(Array.isArray(result.warnings)).toBe(true);

      // Admin status is environment-specific, so assert the SHAPE the admin probe
      // produces rather than concrete values: when the user is resolved, the
      // elevation flag is a boolean or undefined (unprobed/indeterminate).
      if (result.user) {
        const elevation = result.user.adminModeActive;
        expect(elevation === undefined || typeof elevation === 'boolean').toBe(true);
        // A real admin with active elevation must not also raise the elevation warning.
        if (result.user.isAdmin === true && elevation === true) {
          expect(result.warnings.some((w) => w.includes('admin mode is not active'))).toBe(false);
        }
      }

      console.log(
        `  whoami: isAdmin=${result.user?.isAdmin}, adminModeActive=${result.user?.adminModeActive}`,
      );
    });
  });

  describe('action: show', () => {
    it('should return current session context', async () => {
      const input = { action: 'show' };

      // Validate schema
      const validation = ManageContextSchema.safeParse(input);
      expect(validation.success).toBe(true);

      // Execute tool
      const result = (await helper.executeTool('manage_context', input)) as Record<string, unknown>;

      // Verify response structure
      expect(result).toHaveProperty('host');
      expect(result).toHaveProperty('apiUrl');
      expect(result).toHaveProperty('readOnly');
      expect(result).toHaveProperty('oauthMode');

      // Verify types
      expect(typeof result.host).toBe('string');
      expect(typeof result.apiUrl).toBe('string');
      expect(typeof result.readOnly).toBe('boolean');
      expect(typeof result.oauthMode).toBe('boolean');

      // Nothing is kept per chat, so there is no starting state to return to.
      expect(result).not.toHaveProperty('initialContext');

      console.log(`  Context retrieved: host=${result.host}, readOnly=${result.readOnly}`);
    });
  });

  describe('action: list_presets', () => {
    it('should return array of available presets', async () => {
      const result = (await helper.executeTool('manage_context', {
        action: 'list_presets',
      })) as Array<Record<string, unknown>>;

      expect(Array.isArray(result)).toBe(true);

      // Should have at least the built-in presets
      if (result.length > 0) {
        const preset = result[0];
        expect(preset).toHaveProperty('name');
        expect(preset).toHaveProperty('isBuiltIn');

        console.log(`  Found ${result.length} presets`);
        result.forEach((p) => {
          console.log(`    - ${p.name}: ${p.description || 'no description'}`);
        });
      }
    });
  });

  describe('schema validation', () => {
    it('should reject unknown actions', async () => {
      const input = { action: 'unknown_action' };
      const validation = ManageContextSchema.safeParse(input);
      expect(validation.success).toBe(false);
    });

    // Preset, scope and the account of a call are account settings or call arguments;
    // the actions that changed them for one chat are gone.
    it.each(['set_scope', 'clear_scope', 'switch_preset', 'reset', 'switch_account'])(
      'refuses the removed action %s before reaching GitLab',
      async (action) => {
        expect(ManageContextSchema.safeParse({ action }).success).toBe(false);
        await expect(helper.executeTool('manage_context', { action })).rejects.toThrow();
      },
    );
  });
});
