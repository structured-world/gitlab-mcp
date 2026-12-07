/**
 * Unit tests for entity utilities
 * Tests flexible boolean parsing and validation
 */

import {
  flexibleBoolean,
  flexibleBooleanNullable,
  previewFlag,
  assertDefined,
  requiredId,
  numericId,
  validateScopeId,
  paginationFields,
  GITLAB_DEFAULT_PER_PAGE,
  GITLAB_MAX_PER_PAGE,
} from '../../../src/entities/utils';
import { setupMockFetch, resetMocks } from '../../utils/testHelpers';

setupMockFetch();

describe('entity utilities', () => {
  beforeEach(() => {
    resetMocks();
    delete process.env.DEFAULT_NULL;
  });

  describe('flexibleBoolean', () => {
    it('should handle boolean values directly', () => {
      expect(flexibleBoolean.parse(true)).toBe(true);
      expect(flexibleBoolean.parse(false)).toBe(false);
    });

    it('should handle string representations of true', () => {
      expect(flexibleBoolean.parse('true')).toBe(true);
      expect(flexibleBoolean.parse('TRUE')).toBe(true);
      expect(flexibleBoolean.parse('True')).toBe(true);
      expect(flexibleBoolean.parse('t')).toBe(true);
      expect(flexibleBoolean.parse('T')).toBe(true);
      expect(flexibleBoolean.parse('1')).toBe(true);
    });

    it('should handle string representations of false', () => {
      expect(flexibleBoolean.parse('false')).toBe(false);
      expect(flexibleBoolean.parse('FALSE')).toBe(false);
      expect(flexibleBoolean.parse('False')).toBe(false);
      expect(flexibleBoolean.parse('f')).toBe(false);
      expect(flexibleBoolean.parse('F')).toBe(false);
      expect(flexibleBoolean.parse('0')).toBe(false);
      expect(flexibleBoolean.parse('')).toBe(false);
      expect(flexibleBoolean.parse('random')).toBe(false);
    });

    it('should handle numeric values', () => {
      expect(flexibleBoolean.parse(1)).toBe(true);
      expect(flexibleBoolean.parse(0)).toBe(false);
      expect(flexibleBoolean.parse(-1)).toBe(false);
      expect(flexibleBoolean.parse(42)).toBe(false);
    });

    it('should handle null and undefined', () => {
      expect(flexibleBoolean.parse(null)).toBe(false);
      expect(flexibleBoolean.parse(undefined)).toBe(false);
    });

    it('should handle arrays and objects by converting to string', () => {
      expect(flexibleBoolean.parse([])).toBe(false);
      expect(flexibleBoolean.parse({})).toBe(false);
      expect(flexibleBoolean.parse([1, 2, 3])).toBe(false);
      expect(flexibleBoolean.parse({ key: 'value' })).toBe(false);
    });

    it('should handle values that throw when converted to string', () => {
      const problematicValue = {
        toString: () => {
          throw new Error('Cannot convert to string');
        },
      };

      expect(flexibleBoolean.parse(problematicValue)).toBe(false);
    });

    it('should be case insensitive', () => {
      const trueVariants = ['true', 'TRUE', 'True', 'TrUe', 't', 'T'];
      const falseVariants = ['false', 'FALSE', 'False', 'FaLsE', 'f', 'F'];

      trueVariants.forEach((variant) => {
        expect(flexibleBoolean.parse(variant)).toBe(true);
      });

      falseVariants.forEach((variant) => {
        expect(flexibleBoolean.parse(variant)).toBe(false);
      });
    });

    it('should handle edge cases', () => {
      expect(flexibleBoolean.parse('yes')).toBe(false); // Not in the true list
      expect(flexibleBoolean.parse('no')).toBe(false);
      expect(flexibleBoolean.parse('on')).toBe(false);
      expect(flexibleBoolean.parse('off')).toBe(false);
      expect(flexibleBoolean.parse('truthy')).toBe(false); // Starts with 'true' but not exact
      expect(flexibleBoolean.parse(' true ')).toBe(false); // Has whitespace
    });
  });

  // A flag that keeps a call from writing: an unreadable value is refused, never read as
  // false, so a misspelt dry_run cannot select the write path.
  describe('previewFlag', () => {
    it.each([
      [true, true],
      [false, false],
      ['true', true],
      ['TRUE', true],
      ['t', true],
      ['1', true],
      ['false', false],
      ['F', false],
      ['0', false],
    ])('reads %j as %j', (value, expected) => {
      expect(previewFlag.parse(value)).toBe(expected);
    });

    it.each(['true ', 'yes', 'on', '', 2, null])('refuses %j', (value) => {
      expect(previewFlag.safeParse(value).success).toBe(false);
    });
  });

  describe('flexibleBooleanNullable without DEFAULT_NULL', () => {
    beforeEach(() => {
      delete process.env.DEFAULT_NULL;
      // Re-require the module to get fresh instance without DEFAULT_NULL
      jest.resetModules();
    });

    it('should handle null values', () => {
      const { flexibleBooleanNullable } = require('../../../src/entities/utils');

      expect(flexibleBooleanNullable.parse(null)).toBe(null);
      expect(flexibleBooleanNullable.parse(undefined)).toBe(false);
    });

    it('should handle boolean values', () => {
      const { flexibleBooleanNullable } = require('../../../src/entities/utils');

      expect(flexibleBooleanNullable.parse(true)).toBe(true);
      expect(flexibleBooleanNullable.parse(false)).toBe(false);
      expect(flexibleBooleanNullable.parse('true')).toBe(true);
      expect(flexibleBooleanNullable.parse('false')).toBe(false);
    });

    it('should not have a default value', () => {
      const { flexibleBooleanNullable } = require('../../../src/entities/utils');

      // When no value is provided, it should be false (due to preprocessing)
      expect(flexibleBooleanNullable.parse(undefined)).toBe(false);
    });
  });

  describe('flexibleBooleanNullable with DEFAULT_NULL=true', () => {
    beforeEach(() => {
      process.env.DEFAULT_NULL = 'true';
      // Re-require the module to pick up the environment variable
      jest.resetModules();
    });

    afterEach(() => {
      delete process.env.DEFAULT_NULL;
    });

    it('should have null as default value', () => {
      const { flexibleBooleanNullable } = require('../../../src/entities/utils');

      expect(flexibleBooleanNullable.parse(undefined)).toBe(null);
    });

    it('should still handle explicit values', () => {
      const { flexibleBooleanNullable } = require('../../../src/entities/utils');

      expect(flexibleBooleanNullable.parse(true)).toBe(true);
      expect(flexibleBooleanNullable.parse(false)).toBe(false);
      expect(flexibleBooleanNullable.parse('1')).toBe(true);
      expect(flexibleBooleanNullable.parse('0')).toBe(false);
    });
  });

  describe('schema validation behavior', () => {
    it('should work with zod validation context', () => {
      // Test that it behaves correctly as a zod schema
      const result = flexibleBoolean.safeParse('true');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe(true);
      }
    });

    it('should handle validation errors appropriately', () => {
      // This should not fail since flexibleBoolean accepts any input
      const result = flexibleBoolean.safeParse('invalid-value');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe(false);
      }
    });

    it('should work with nullable schema validation', () => {
      const result = flexibleBooleanNullable.safeParse(null);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe(null);
      }
    });
  });

  describe('preprocessing behavior', () => {
    it('should apply preprocessing before zod boolean validation', () => {
      // The preprocess function should convert strings to booleans
      // before the zod boolean schema validates them

      const testCases = [
        { input: 'true', expected: true },
        { input: 'false', expected: false },
        { input: '1', expected: true },
        { input: '0', expected: false },
        { input: 't', expected: true },
        { input: 'random', expected: false },
      ];

      testCases.forEach(({ input, expected }) => {
        const result = flexibleBoolean.safeParse(input);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toBe(expected);
        }
      });
    });

    it('should handle preprocessing errors gracefully', () => {
      // Test the catch block in the preprocessing function
      const problematicValue = {
        toString: () => {
          throw new Error('Conversion error');
        },
        valueOf: () => {
          throw new Error('Value error');
        },
      };

      const result = flexibleBoolean.safeParse(problematicValue);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe(false);
      }
    });
  });

  describe('integration with different data types', () => {
    it('should handle form data style inputs', () => {
      // Common form input scenarios
      expect(flexibleBoolean.parse('on')).toBe(false); // HTML checkbox 'on' is not in true list
      expect(flexibleBoolean.parse('checked')).toBe(false);
      expect(flexibleBoolean.parse('')).toBe(false); // Empty string from unchecked input
    });

    it('should handle API response style inputs', () => {
      // Common API boolean representations
      expect(flexibleBoolean.parse(1)).toBe(true);
      expect(flexibleBoolean.parse(0)).toBe(false);
      expect(flexibleBoolean.parse('Y')).toBe(false); // Not in the true list
      expect(flexibleBoolean.parse('N')).toBe(false);
    });

    it('should handle configuration file style inputs', () => {
      // Common config file boolean representations
      expect(flexibleBoolean.parse('TRUE')).toBe(true);
      expect(flexibleBoolean.parse('FALSE')).toBe(false);
      expect(flexibleBoolean.parse('true')).toBe(true);
      expect(flexibleBoolean.parse('false')).toBe(false);
    });
  });

  describe('consistency with GitLab API expectations', () => {
    it('should handle GitLab-style boolean parameters', () => {
      // GitLab API commonly uses these boolean representations
      expect(flexibleBoolean.parse(true)).toBe(true);
      expect(flexibleBoolean.parse(false)).toBe(false);
      expect(flexibleBoolean.parse('true')).toBe(true);
      expect(flexibleBoolean.parse('false')).toBe(false);
    });

    it('should work for GitLab merge request options', () => {
      // Common MR boolean options
      const mrOptions = {
        squash: flexibleBoolean.parse('true'),
        deleteSourceBranch: flexibleBoolean.parse(true),
        skipCi: flexibleBoolean.parse('1'),
        allowCollaboration: flexibleBoolean.parse(false),
      };

      expect(mrOptions.squash).toBe(true);
      expect(mrOptions.deleteSourceBranch).toBe(true);
      expect(mrOptions.skipCi).toBe(true);
      expect(mrOptions.allowCollaboration).toBe(false);
    });
  });

  describe('assertDefined', () => {
    it('should not throw for defined string values', () => {
      expect(() => assertDefined('hello', 'testField')).not.toThrow();
    });

    it('should not throw for defined number values', () => {
      expect(() => assertDefined(42, 'testField')).not.toThrow();
      expect(() => assertDefined(0, 'testField')).not.toThrow();
    });

    it('should not throw for defined boolean values', () => {
      expect(() => assertDefined(true, 'testField')).not.toThrow();
      expect(() => assertDefined(false, 'testField')).not.toThrow();
    });

    it('should not throw for defined null values', () => {
      // null is defined (just not a value) - assertDefined only checks for undefined
      expect(() => assertDefined(null, 'testField')).not.toThrow();
    });

    it('should not throw for empty string', () => {
      expect(() => assertDefined('', 'testField')).not.toThrow();
    });

    it('should not throw for defined object values', () => {
      expect(() => assertDefined({}, 'testField')).not.toThrow();
      expect(() => assertDefined({ key: 'value' }, 'testField')).not.toThrow();
    });

    it('should not throw for defined array values', () => {
      expect(() => assertDefined([], 'testField')).not.toThrow();
      expect(() => assertDefined([1, 2, 3], 'testField')).not.toThrow();
    });

    it('should throw for undefined values', () => {
      expect(() => assertDefined(undefined, 'project_id')).toThrow(
        'project_id is required but was not provided',
      );
    });

    it('should include field name in error message', () => {
      expect(() => assertDefined(undefined, 'merge_request_iid')).toThrow(
        'merge_request_iid is required but was not provided',
      );
    });

    it('should work with TypeScript type narrowing', () => {
      // This test verifies that assertDefined properly narrows types
      const maybeString: string | undefined = 'test';
      assertDefined(maybeString, 'testField');
      // After assertDefined, TypeScript should know this is a string
      const definitelyString: string = maybeString;
      expect(definitelyString).toBe('test');
    });
  });

  describe('requiredId', () => {
    it('should accept string values', () => {
      expect(requiredId.parse('123')).toBe('123');
      expect(requiredId.parse('project/path')).toBe('project/path');
    });

    it('should convert numeric values to strings', () => {
      expect(requiredId.parse(123)).toBe('123');
      expect(requiredId.parse(0)).toBe('0');
      expect(requiredId.parse(-1)).toBe('-1');
    });

    it('should reject undefined values', () => {
      expect(() => requiredId.parse(undefined)).toThrow();
    });

    it('should reject null values', () => {
      expect(() => requiredId.parse(null)).toThrow();
    });

    it('should reject empty strings', () => {
      expect(() => requiredId.parse('')).toThrow();
    });

    // Coercing ["team/other"] to "team/other" let a target the scope checks never saw (they
    // ignore arrays) reach the handler.
    it('rejects arrays, objects and booleans instead of coercing them', () => {
      for (const value of [['team/other'], [5], { id: 'team/other' }, true]) {
        expect(requiredId.safeParse(value).success).toBe(false);
      }
    });
  });

  describe('numericId', () => {
    it('rejects arrays instead of coercing them', () => {
      expect(numericId.safeParse([5]).success).toBe(false);
      expect(numericId.safeParse(['5']).success).toBe(false);
      expect(numericId.safeParse(5).success).toBe(true);
      expect(numericId.safeParse('5').success).toBe(true);
    });
  });

  describe('paginationFields', () => {
    it('should export correct default constants', () => {
      expect(GITLAB_DEFAULT_PER_PAGE).toBe(20);
      expect(GITLAB_MAX_PER_PAGE).toBe(100);
    });

    it('should return per_page and page fields', () => {
      const fields = paginationFields();
      expect(fields).toHaveProperty('per_page');
      expect(fields).toHaveProperty('page');
    });

    it('should use default values when no arguments provided', () => {
      const fields = paginationFields();
      const { z } = require('zod');
      const schema = z.object(fields);

      // Parse with empty object - should get defaults
      const result = schema.parse({});
      expect(result.per_page).toBe(20);
      expect(result.page).toBeUndefined();
    });

    it('should allow custom default per_page', () => {
      const fields = paginationFields(50);
      const { z } = require('zod');
      const schema = z.object(fields);

      const result = schema.parse({});
      expect(result.per_page).toBe(50);
    });

    it('should allow custom max per_page', () => {
      const fields = paginationFields(20, 50);
      const { z } = require('zod');
      const schema = z.object(fields);

      // Should reject values above custom max
      const result = schema.safeParse({ per_page: 51 });
      expect(result.success).toBe(false);

      // Should accept values at custom max
      const validResult = schema.safeParse({ per_page: 50 });
      expect(validResult.success).toBe(true);
    });

    it('should validate per_page is positive integer', () => {
      const fields = paginationFields();
      const { z } = require('zod');
      const schema = z.object(fields);

      expect(schema.safeParse({ per_page: 0 }).success).toBe(false);
      expect(schema.safeParse({ per_page: -1 }).success).toBe(false);
      expect(schema.safeParse({ per_page: 1.5 }).success).toBe(false);
      expect(schema.safeParse({ per_page: 1 }).success).toBe(true);
    });

    it('should validate per_page does not exceed max', () => {
      const fields = paginationFields();
      const { z } = require('zod');
      const schema = z.object(fields);

      expect(schema.safeParse({ per_page: 100 }).success).toBe(true);
      expect(schema.safeParse({ per_page: 101 }).success).toBe(false);
    });

    it('should validate page is positive integer', () => {
      const fields = paginationFields();
      const { z } = require('zod');
      const schema = z.object(fields);

      expect(schema.safeParse({ page: 0 }).success).toBe(false);
      expect(schema.safeParse({ page: -1 }).success).toBe(false);
      expect(schema.safeParse({ page: 1.5 }).success).toBe(false);
      expect(schema.safeParse({ page: 1 }).success).toBe(true);
      expect(schema.safeParse({ page: 100 }).success).toBe(true);
    });

    it('should include dynamic description with default values', () => {
      const fields = paginationFields(25, 75);
      // The description should mention the custom defaults
      const perPageDesc = fields.per_page.description;
      expect(perPageDesc).toContain('25');
      expect(perPageDesc).toContain('75');
    });

    it('should throw error when defaultPerPage exceeds maxPerPage', () => {
      expect(() => paginationFields(100, 50)).toThrow(
        'Invalid pagination config: defaultPerPage (100) cannot exceed maxPerPage (50)',
      );
    });

    it('should allow equal defaultPerPage and maxPerPage', () => {
      expect(() => paginationFields(50, 50)).not.toThrow();
      const fields = paginationFields(50, 50);
      const { z } = require('zod');
      const schema = z.object(fields);
      expect(schema.safeParse({ per_page: 50 }).success).toBe(true);
    });

    it('should not include misleading default in page description', () => {
      const fields = paginationFields();
      const pageDesc = fields.page.description;
      // Page description should NOT mention "default: 1" since there's no actual default
      expect(pageDesc).not.toContain('default');
    });
  });

  describe('validateScopeId', () => {
    it('should return true for project scope with projectId', () => {
      expect(validateScopeId({ scope: 'project', projectId: 'test/project' })).toBe(true);
      expect(validateScopeId({ scope: 'project', projectId: '123' })).toBe(true);
    });

    it('should return true for group scope with groupId', () => {
      expect(validateScopeId({ scope: 'group', groupId: 'test-group' })).toBe(true);
      expect(validateScopeId({ scope: 'group', groupId: '456' })).toBe(true);
    });

    it('should return false for project scope without projectId', () => {
      expect(validateScopeId({ scope: 'project' })).toBe(false);
      expect(validateScopeId({ scope: 'project', groupId: 'test-group' })).toBe(false);
    });

    it('should return false for group scope without groupId', () => {
      expect(validateScopeId({ scope: 'group' })).toBe(false);
      expect(validateScopeId({ scope: 'group', projectId: 'test/project' })).toBe(false);
    });

    it('should return false for project scope with empty projectId', () => {
      expect(validateScopeId({ scope: 'project', projectId: '' })).toBe(false);
    });

    it('should return false for group scope with empty groupId', () => {
      expect(validateScopeId({ scope: 'group', groupId: '' })).toBe(false);
    });

    it('should return true when both IDs are provided for project scope', () => {
      // Only projectId matters for project scope
      expect(
        validateScopeId({ scope: 'project', projectId: 'test/project', groupId: 'test-group' }),
      ).toBe(true);
    });

    it('should return true when both IDs are provided for group scope', () => {
      // Only groupId matters for group scope
      expect(
        validateScopeId({ scope: 'group', projectId: 'test/project', groupId: 'test-group' }),
      ).toBe(true);
    });
  });
});
