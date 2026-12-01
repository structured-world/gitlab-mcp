/**
 * Unit tests for manage_context schema
 *
 * Tests the ManageContextSchema discriminated union and all action schemas.
 */

import { ManageContextSchema } from '../../../../src/entities/context/schema';

describe('ManageContextSchema', () => {
  describe('action: show', () => {
    it('should parse valid show action', () => {
      const input = { action: 'show' };
      const result = ManageContextSchema.safeParse(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.action).toBe('show');
      }
    });
  });

  describe('action: list_presets', () => {
    it('should parse valid list_presets action', () => {
      const input = { action: 'list_presets' };
      const result = ManageContextSchema.safeParse(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.action).toBe('list_presets');
      }
    });
  });

  // A request carries no chat identity, so nothing can be changed for one chat: preset,
  // scope and account are account settings or call arguments, and the actions that changed
  // them per chat are not offered. The profile actions only recorded a profile's name.
  it.each([
    { action: 'list_profiles' },
    { action: 'switch_profile', profile: 'production' },
    { action: 'switch_preset', preset: 'readonly' },
    { action: 'set_scope', namespace: 'my-group' },
    { action: 'clear_scope' },
    { action: 'reset' },
    { action: 'switch_account', account: 'gitlab:abc' },
  ])('rejects the removed action %j', (input) => {
    expect(ManageContextSchema.safeParse(input).success).toBe(false);
  });

  describe('action: unlink_account', () => {
    it('requires the account to unlink', () => {
      expect(ManageContextSchema.safeParse({ action: 'unlink_account' }).success).toBe(false);
      expect(ManageContextSchema.safeParse({ action: 'unlink_account', account: '' }).success).toBe(
        false,
      );
      expect(
        ManageContextSchema.safeParse({ action: 'unlink_account', account: 'gitlab:abc' }).success,
      ).toBe(true);
    });
  });

  describe('invalid actions', () => {
    it('should reject unknown action', () => {
      const input = { action: 'unknown' };
      const result = ManageContextSchema.safeParse(input);
      expect(result.success).toBe(false);
    });

    it('should reject empty action', () => {
      const input = { action: '' };
      const result = ManageContextSchema.safeParse(input);
      expect(result.success).toBe(false);
    });

    it('should reject missing action', () => {
      const input = {};
      const result = ManageContextSchema.safeParse(input);
      expect(result.success).toBe(false);
    });
  });
});
