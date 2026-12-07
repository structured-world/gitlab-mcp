import { z } from 'zod';
import { isActionDenied } from '../config';

const DEFAULT_NULL = process.env.DEFAULT_NULL === 'true';

/**
 * GitLab REST API default pagination value.
 * @see https://docs.gitlab.com/ee/api/rest/index.html#pagination
 */
export const GITLAB_DEFAULT_PER_PAGE = 20;

/**
 * Maximum items per page allowed by GitLab API.
 */
export const GITLAB_MAX_PER_PAGE = 100;

/**
 * Creates pagination fields for Zod schemas with dynamic descriptions.
 * The description automatically includes the default value.
 *
 * @param defaultPerPage - Default items per page (default: 20)
 * @param maxPerPage - Maximum items per page (default: 100)
 * @returns Object with page and per_page Zod fields
 *
 * @example
 * // In schema definition:
 * const ListSchema = z.object({
 *   action: z.literal("list"),
 *   ...paginationFields(),  // Uses GitLab defaults (20, max 100)
 * });
 *
 * @example
 * // With custom default:
 * const ListSchema = z.object({
 *   action: z.literal("list"),
 *   ...paginationFields(50),  // Default 50, max 100
 * });
 */
export function paginationFields(
  defaultPerPage: number = GITLAB_DEFAULT_PER_PAGE,
  maxPerPage: number = GITLAB_MAX_PER_PAGE,
) {
  if (defaultPerPage > maxPerPage) {
    throw new Error(
      `Invalid pagination config: defaultPerPage (${defaultPerPage}) cannot exceed maxPerPage (${maxPerPage})`,
    );
  }
  return {
    per_page: z
      .number()
      .int()
      .min(1)
      .max(maxPerPage)
      .optional()
      .default(defaultPerPage)
      .describe(`Number of items per page (default: ${defaultPerPage}, max: ${maxPerPage})`),
    page: z.number().int().min(1).optional().describe('Page number'),
  };
}

export const flexibleBoolean = z.preprocess((val) => {
  if (typeof val === 'boolean') {
    return val;
  }
  try {
    const result = String(val).toLowerCase();
    return ['true', 't', '1'].includes(result);
  } catch {
    return false;
  }
}, z.boolean());

/**
 * A flag that keeps a call from writing, such as dry_run. It reads booleans and the string
 * forms flexibleBoolean takes for true or false, and refuses anything else instead of
 * reading it as false, so a misspelt flag never selects the write path.
 */
export const previewFlag = z.preprocess((val) => {
  if (typeof val !== 'string') return val;
  const word = val.toLowerCase();
  if (['true', 't', '1'].includes(word)) return true;
  if (['false', 'f', '0'].includes(word)) return false;
  return val;
}, z.boolean());

export const flexibleBooleanNullable = DEFAULT_NULL
  ? flexibleBoolean.nullable().default(null)
  : flexibleBoolean.nullable();

/**
 * A string or a number as text; anything else is left for the string schema to refuse.
 * Coercing an array such as ["team/other"] would hand the handler a target that the scope
 * checks, which read only strings and numbers, never saw.
 */
const idText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : (value ?? '');

/**
 * Required ID field that accepts string or number input. Undefined and null are refused
 * rather than turned into the text "undefined"/"null", and so are arrays and objects.
 */
export const requiredId = z.preprocess(idText, z.string().min(1));

/** A positive numeric GitLab ID or IID, validated before any API request. */
export const numericId = z.preprocess(
  (value) => (typeof value === 'number' && !Number.isSafeInteger(value) ? '' : idText(value)),
  z.string().regex(/^[1-9]\d*$/, 'Expected a positive integer ID'),
);

/**
 * Asserts that a value is defined (not undefined).
 * Used for fields validated by Zod .refine() where TypeScript cannot
 * automatically narrow the type after runtime validation.
 *
 * Note: This intentionally only checks for undefined, not empty strings.
 * Empty string validation is handled by Zod schema .refine() checks which
 * run during Schema.parse(args) BEFORE handler code executes. This function
 * exists solely for TypeScript type narrowing after validation passes.
 *
 * @param value - The value to assert
 * @param fieldName - Name of the field for error messages
 * @throws Error if value is undefined
 */
export function assertDefined<T>(value: T | undefined, fieldName: string): asserts value is T {
  if (value === undefined) {
    throw new Error(`${fieldName} is required but was not provided`);
  }
}

/**
 * Validates that the appropriate ID field is provided based on scope.
 * Used by webhook schemas to ensure projectId or groupId is present.
 *
 * @param data - Object containing scope, projectId, and groupId fields
 * @returns true if validation passes
 */
export function validateScopeId(data: {
  scope: 'project' | 'group';
  projectId?: string;
  groupId?: string;
}): boolean {
  if (data.scope === 'project') {
    return !!data.projectId;
  }
  if (data.scope === 'group') {
    return !!data.groupId;
  }
  return true;
}

/**
 * Reject a tool action disabled via denied-actions config, even if it bypassed
 * schema-level filtering. Shared by entity handlers so the guard is defined once.
 *
 * @throws Error when the action is denied for the given tool.
 */
export function assertActionAllowed(toolName: string, action: string): void {
  if (isActionDenied(toolName, action)) {
    throw new Error(`Action '${action}' is not allowed for ${toolName} tool`);
  }
}
