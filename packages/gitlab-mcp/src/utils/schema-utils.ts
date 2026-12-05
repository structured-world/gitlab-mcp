/**
 * Schema Utilities for Discriminated Union Transformation
 *
 * Provides functions to:
 * 1. Filter actions from discriminated union schemas
 * 2. Flatten discriminated unions to flat schemas (for AI clients)
 * 3. Apply description overrides at all levels
 *
 * Schema Pipeline:
 *   Discriminated Union (source)
 *     → Filter denied actions (remove branches)
 *     → Apply description overrides
 *     → Flatten to single object (for current AI clients)
 *     → Output JSON Schema
 */

import {
  GITLAB_DENIED_ACTIONS,
  GITLAB_SCHEMA_MODE,
  detectSchemaMode,
  getActionDescriptionOverrides,
  getParamDescriptionOverrides,
} from '../config';
import { logDebug, logWarn } from '../logger';

// ============================================================================
// Per-Session Schema Mode (for GITLAB_SCHEMA_MODE=auto)
// ============================================================================

export type ClientSchemaMode = 'flat' | 'discriminated';

// ============================================================================
// Types
// ============================================================================

interface JSONSchemaProperty {
  type?: string;
  enum?: string[];
  const?: string;
  description?: string;
  [key: string]: unknown;
}

interface JSONSchema {
  type?: string;
  properties?: Record<string, JSONSchemaProperty>;
  required?: string[];
  description?: string;
  oneOf?: JSONSchema[];
  anyOf?: JSONSchema[];
  allOf?: JSONSchema[];
  discriminator?: { propertyName: string };
  $schema?: string;
  [key: string]: unknown;
}

// ============================================================================
// Core Transformation Functions
// ============================================================================

/** Lowercase action names; satisfied by a Set and by a Map keyed by action. */
export interface ActionNames {
  readonly size: number;
  has(action: string): boolean;
  keys(): Iterable<string>;
}

const NO_ACTIONS: ActionNames = new Set<string>();

/**
 * Lowercase actions removed from a tool: denied by configuration, plus those the
 * connected instance cannot serve.
 */
function removedActions(toolName: string, unavailable: ActionNames): ActionNames {
  const denied = GITLAB_DENIED_ACTIONS.get(toolName.toLowerCase());
  if (unavailable.size === 0) return denied ?? NO_ACTIONS;
  if (!denied || denied.size === 0) return unavailable;
  return new Set([...denied, ...unavailable.keys()]);
}

/**
 * Filter branches from a discriminated union JSON schema based on denied actions
 *
 * @param schema - JSON schema with oneOf (discriminated union)
 * @param toolName - Tool name for looking up denied actions
 * @param unavailable - Lowercase actions the instance cannot serve
 * @returns Filtered schema with denied action branches removed
 */
export function filterDiscriminatedUnionActions(
  schema: JSONSchema,
  toolName: string,
  unavailable: ActionNames = NO_ACTIONS,
): JSONSchema {
  return dropUnionActions(schema, toolName, removedActions(toolName, unavailable));
}

/** The union without the branches of the given lowercase actions. */
function dropUnionActions(
  schema: JSONSchema,
  toolName: string,
  deniedActions: ActionNames,
): JSONSchema {
  // If no oneOf, this isn't a discriminated union - return as-is
  if (!schema.oneOf || deniedActions.size === 0) {
    return schema;
  }

  // Deep clone to avoid mutating original
  const result = JSON.parse(JSON.stringify(schema)) as JSONSchema;

  // Filter oneOf branches - keep only allowed actions
  const originalOneOf = result.oneOf ?? [];
  result.oneOf = originalOneOf.filter((branch) => {
    // Find the action value in this branch
    const actionProp = branch.properties?.action;
    if (!actionProp) return true; // Keep branches without action

    // Check if action is a const (literal)
    if (actionProp.const) {
      const isAllowed = !deniedActions.has(actionProp.const.toLowerCase());
      if (!isAllowed) {
        logDebug(`Tool '${toolName}': filtered out action '${actionProp.const}' from schema`);
      }
      return isAllowed;
    }

    // Check if action is an enum with single value
    if (actionProp.enum?.[0]) {
      const isAllowed = !deniedActions.has(actionProp.enum[0].toLowerCase());
      if (!isAllowed) {
        logDebug(`Tool '${toolName}': filtered out action '${actionProp.enum[0]}' from schema`);
      }
      return isAllowed;
    }

    return true; // Keep if we can't determine action
  });

  // If all branches filtered out, return empty schema
  if (result.oneOf.length === 0) {
    logWarn(`Tool '${toolName}': all actions filtered out!`);
    return { type: 'object', properties: {} };
  }

  // If only one branch left, we could simplify but keep oneOf for consistency
  return result;
}

/**
 * Merge two definitions of one parameter from different actions into a schema both satisfy.
 * Objects (and arrays of objects) merge recursively like the flat schema itself: properties
 * are united and only those required by both stay required, so each action's own values stay
 * valid; the action's handler still validates them exactly. Any other pair keeps the first
 * definition, with the longer description.
 */
function mergePropertySchemas(
  first: JSONSchemaProperty,
  second: JSONSchemaProperty,
): JSONSchemaProperty {
  const merged: JSONSchemaProperty = { ...first };
  if (second.description && second.description.length > (first.description ?? '').length) {
    merged.description = second.description;
  }
  const isObject = (schema: JSONSchemaProperty): boolean =>
    schema.type === 'object' && typeof schema.properties === 'object';
  const isArray = (schema: JSONSchemaProperty): boolean =>
    schema.type === 'array' && typeof schema.items === 'object' && schema.items !== null;

  if (isArray(first) && isArray(second)) {
    merged.items = mergePropertySchemas(
      first.items as JSONSchemaProperty,
      second.items as JSONSchemaProperty,
    );
    return merged;
  }
  if (!isObject(first) || !isObject(second)) return merged;

  const firstProps = first.properties as Record<string, JSONSchemaProperty>;
  const secondProps = second.properties as Record<string, JSONSchemaProperty>;
  const properties: Record<string, JSONSchemaProperty> = { ...firstProps };
  for (const [name, definition] of Object.entries(secondProps)) {
    properties[name] = properties[name]
      ? mergePropertySchemas(properties[name], definition)
      : definition;
  }
  merged.properties = properties;
  const secondRequired = new Set((second.required as string[] | undefined) ?? []);
  const required = ((first.required as string[] | undefined) ?? []).filter((name) =>
    secondRequired.has(name),
  );
  if (required.length > 0) merged.required = required;
  else delete merged.required;
  // Every property either side allows is listed, so closing the merged object stays exact.
  if (first.additionalProperties !== false || second.additionalProperties !== false) {
    delete merged.additionalProperties;
  }
  return merged;
}

/**
 * Flatten a discriminated union JSON schema to a flat object schema
 *
 * This is needed because Claude API doesn't support oneOf/anyOf at root level.
 * We merge all branches into a single object with:
 * - action: enum of all allowed actions
 * - All parameters from all branches (made optional except shared required ones)
 *
 * @param schema - JSON schema with oneOf (discriminated union)
 * @returns Flat JSON schema compatible with Claude API
 */
export function flattenDiscriminatedUnion(schema: JSONSchema): JSONSchema {
  // If no oneOf, already flat
  if (!schema.oneOf || schema.oneOf.length === 0) {
    return schema;
  }

  // Collect all properties and track which are shared vs branch-specific
  const allProperties: Record<string, JSONSchemaProperty> = {};
  const propertyBranches: Map<string, number> = new Map(); // prop -> count of branches using it
  const actionValues: string[] = [];
  const totalBranches = schema.oneOf.length;

  // Properties required in ALL branches: a property a branch does not require, or does not
  // have at all, is optional in the flat schema. `action` is required separately below.
  const branches = schema.oneOf;
  const requiredInAllBranches = new Set(
    (branches[0].required ?? []).filter(
      (name) =>
        name !== 'action' && branches.every((branch) => (branch.required ?? []).includes(name)),
    ),
  );

  for (const branch of schema.oneOf) {
    if (!branch.properties) continue;

    for (const [propName, propDef] of Object.entries(branch.properties)) {
      // Track action values
      if (propName === 'action') {
        if (propDef.const) {
          actionValues.push(propDef.const);
        } else if (propDef.enum) {
          actionValues.push(...propDef.enum);
        }
        continue; // Handle action separately
      }

      // Merge property definition
      if (!allProperties[propName]) {
        allProperties[propName] = { ...propDef };
        propertyBranches.set(propName, 1);
      } else {
        propertyBranches.set(propName, (propertyBranches.get(propName) ?? 0) + 1);
        allProperties[propName] = mergePropertySchemas(allProperties[propName], propDef);
      }
    }
  }

  // Build flat schema
  const flatSchema: JSONSchema = {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: [...new Set(actionValues)], // Deduplicate
        description: `Action to perform: ${[...new Set(actionValues)].join(', ')}`,
      },
      ...allProperties,
    },
    required: ['action', ...Array.from(requiredInAllBranches)],
  };

  // Add descriptions for parameters that are only used by specific actions
  for (const [propName, count] of propertyBranches) {
    if (count < totalBranches && allProperties[propName]) {
      // This property is not in all branches - find which actions use it
      const actionsUsingProp: string[] = [];
      for (const branch of schema.oneOf) {
        if (branch.properties?.[propName]) {
          const actionProp = branch.properties.action;
          if (actionProp?.const) {
            actionsUsingProp.push(actionProp.const);
          } else if (actionProp?.enum?.[0]) {
            actionsUsingProp.push(actionProp.enum[0]);
          }
        }
      }

      // Append "Used by: action1, action2" to description if not already mentioned
      const propRef = flatSchema.properties?.[propName];
      if (propRef) {
        const currentDesc = propRef.description ?? '';
        if (actionsUsingProp.length > 0 && !currentDesc.includes('Required for')) {
          const actionList = actionsUsingProp.map((a) => `'${a}'`).join(', ');
          propRef.description =
            currentDesc + (currentDesc ? ' ' : '') + `Required for ${actionList} action(s).`;
        }
      }
    }
  }

  // Copy over $schema if present
  if (schema.$schema) {
    flatSchema.$schema = schema.$schema;
  }

  return flatSchema;
}

/**
 * Apply description overrides to properties in a schema branch
 * Helper function for applyDescriptionOverrides
 */
function applyOverridesToProperties(
  properties: Record<string, JSONSchemaProperty>,
  toolName: string,
  paramOverrides: Map<string, string>,
  actionOverrides: Map<string, string>,
): void {
  const lowerToolName = toolName.toLowerCase();

  for (const [propName, prop] of Object.entries(properties)) {
    const paramKey = `${lowerToolName}:${propName.toLowerCase()}`;
    const override = paramOverrides.get(paramKey);
    if (override) {
      prop.description = override;
      logDebug(`Applied param override for '${toolName}.${propName}': "${override}"`);
    }

    // For action property, also check action-level overrides
    if (propName === 'action') {
      const actionKey = `${lowerToolName}:action`;
      const actionOverride = actionOverrides.get(actionKey);
      if (actionOverride) {
        prop.description = actionOverride;
        logDebug(`Applied action override for '${toolName}': "${actionOverride}"`);
      }
    }
  }
}

/**
 * Apply description overrides to a JSON schema
 * Works with both flat schemas and discriminated unions (oneOf)
 *
 * @param schema - JSON schema to modify (flat or discriminated union)
 * @param toolName - Tool name for looking up overrides
 * @returns Schema with description overrides applied
 */
export function applyDescriptionOverrides(schema: JSONSchema, toolName: string): JSONSchema {
  const actionOverrides = getActionDescriptionOverrides();
  const paramOverrides = getParamDescriptionOverrides();

  // Check if any overrides exist for this tool
  const lowerToolName = toolName.toLowerCase();
  const hasOverrides = [...paramOverrides.keys(), ...actionOverrides.keys()].some((key) =>
    key.startsWith(`${lowerToolName}:`),
  );

  if (!hasOverrides) {
    return schema;
  }

  // Deep clone
  const result = JSON.parse(JSON.stringify(schema)) as JSONSchema;

  // Handle discriminated union (oneOf) - apply overrides to each branch
  if (result.oneOf) {
    for (const branch of result.oneOf) {
      if (branch.properties) {
        applyOverridesToProperties(branch.properties, toolName, paramOverrides, actionOverrides);
      }
    }
    return result;
  }

  // Handle flat schema
  if (result.properties) {
    applyOverridesToProperties(result.properties, toolName, paramOverrides, actionOverrides);
  }

  return result;
}

// ============================================================================
// Schema Format Configuration
// ============================================================================

/**
 * Get the effective schema mode
 * - If GITLAB_SCHEMA_MODE is 'flat' or 'discriminated': use that directly
 * - If GITLAB_SCHEMA_MODE is 'auto': use detected mode from clientInfo, or 'flat' as fallback
 */
export function getSchemaMode(clientName?: string): ClientSchemaMode {
  if (GITLAB_SCHEMA_MODE === 'auto') {
    return detectSchemaMode(clientName);
  }
  // Explicit mode configured
  return GITLAB_SCHEMA_MODE;
}

// ============================================================================
// Main Pipeline Function
// ============================================================================

/**
 * Transform a tool's input schema through the full pipeline:
 * 1. Filter denied actions (removes oneOf branches or enum values)
 * 2. Apply description overrides (works on oneOf branches or flat properties)
 * 3. Conditional flatten (based on GITLAB_SCHEMA_MODE config)
 *
 * @param toolName - Tool name
 * @param inputSchema - Original JSON schema (may be discriminated union or flat)
 * @param unavailableActions - Lowercase actions the connected instance cannot serve
 * @returns Transformed JSON schema ready for clients
 */
export function transformToolSchema(
  toolName: string,
  inputSchema: JSONSchema,
  unavailableActions: ActionNames = NO_ACTIONS,
  schemaMode: ClientSchemaMode = getSchemaMode(),
): JSONSchema {
  let schema = inputSchema;

  // Step 1: Filter denied and unavailable actions
  if (schema.oneOf) {
    schema = filterDiscriminatedUnionActions(schema, toolName, unavailableActions);
  } else if (schema.properties?.action?.enum) {
    // Flat schema with action enum - filter the enum directly
    schema = filterFlatSchemaActions(schema, toolName, unavailableActions);
  }

  // Step 2: Apply description overrides (works on oneOf or flat)
  schema = applyDescriptionOverrides(schema, toolName);

  // Step 3: Conditional flatten based on config
  if (schemaMode === 'flat' && schema.oneOf) {
    schema = flattenDiscriminatedUnion(schema);
  }

  return schema;
}

/**
 * Filter actions from a flat schema (legacy support)
 * Used for schemas that haven't been migrated to discriminated union yet
 */
function filterFlatSchemaActions(
  schema: JSONSchema,
  toolName: string,
  unavailable: ActionNames,
): JSONSchema {
  return dropFlatActions(schema, toolName, removedActions(toolName, unavailable));
}

/** The flat schema without the given lowercase actions in its action enum. */
function dropFlatActions(
  schema: JSONSchema,
  toolName: string,
  deniedActions: ActionNames,
): JSONSchema {
  if (deniedActions.size === 0) {
    return schema;
  }

  // Deep clone
  const result = JSON.parse(JSON.stringify(schema)) as JSONSchema;

  if (result.properties?.action?.enum) {
    const originalActions = result.properties.action.enum;
    const filteredActions = originalActions.filter(
      (action) => !deniedActions.has(action.toLowerCase()),
    );

    if (filteredActions.length === 0) {
      logWarn(`Tool '${toolName}': all actions filtered out from flat schema!`);
    } else if (filteredActions.length < originalActions.length) {
      result.properties.action.enum = filteredActions;
      result.properties.action.description = `Action to perform: ${filteredActions.join(', ')}`;
      logDebug(
        `Tool '${toolName}': filtered flat schema actions [${originalActions.join(', ')}] -> [${filteredActions.join(', ')}]`,
      );
    }
  }

  return result;
}

// ============================================================================
// Parameter-Level Tier Filtering
// ============================================================================

/**
 * Strip tier-restricted parameters from a JSON Schema.
 * Removes properties and their required entries for parameters that are
 * unavailable at the current GitLab instance tier/version.
 *
 * Works with both flat schemas and discriminated unions (oneOf).
 *
 * @param schema - JSON schema (already transformed by the main pipeline)
 * @param restrictedParams - Parameter names to remove from the schema
 * @returns Schema with restricted parameters removed
 */
export function stripTierRestrictedParameters(
  schema: JSONSchema,
  restrictedParams: string[],
): JSONSchema {
  if (restrictedParams.length === 0) {
    return schema;
  }

  // Deep clone to avoid mutating original
  const result = JSON.parse(JSON.stringify(schema)) as JSONSchema;
  const restrictedSet = new Set(restrictedParams);

  if (result.oneOf) {
    // Discriminated union: strip from each branch
    for (const branch of result.oneOf) {
      stripFromProperties(branch, restrictedSet);
    }
  } else {
    // Flat schema: strip from top-level properties
    stripFromProperties(result, restrictedSet);
  }

  return result;
}

/**
 * Remove restricted parameters from a schema object's properties and required array
 */
function stripFromProperties(schema: JSONSchema, restrictedParams: Set<string>): void {
  if (schema.properties) {
    for (const paramName of restrictedParams) {
      if (paramName in schema.properties) {
        delete schema.properties[paramName];
      }
    }
  }

  if (schema.required) {
    schema.required = schema.required.filter((name) => !restrictedParams.has(name));
  }
}

/**
 * Add an optional parameter to the branches of the given actions (discriminated union), or
 * to a flat schema whose action enum names any of them. A schema without them is returned
 * unchanged; otherwise the result is a copy.
 */
export function addActionParameter(
  schema: JSONSchema,
  actions: readonly string[],
  name: string,
  property: JSONSchemaProperty & { description: string },
): JSONSchema {
  if (actions.length === 0) return schema;
  const wanted = new Set<unknown>(actions);
  if (schema.oneOf) {
    // A branch names its action as a const, or as a one-value enum.
    const accepting = schema.oneOf.map((branch) => {
      const action = branch.properties?.action;
      return wanted.has(action?.const ?? action?.enum?.[0]);
    });
    if (!accepting.includes(true)) return schema;
    return {
      ...schema,
      oneOf: schema.oneOf.map((branch, index) =>
        accepting[index]
          ? { ...branch, properties: { ...branch.properties, [name]: { ...property } } }
          : branch,
      ),
    };
  }
  const enumerated = schema.properties?.action?.enum ?? [];
  const accepting = enumerated.filter((action) => wanted.has(action));
  if (accepting.length === 0) return schema;
  const quoted = accepting.map((action) => `'${action}'`).join(', ');
  const description =
    accepting.length === enumerated.length
      ? property.description
      : `${property.description} Only for ${quoted}.`;
  return {
    ...schema,
    properties: { ...schema.properties, [name]: { ...property, description } },
  };
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Check if all actions of a tool are denied by configuration or, when given,
 * unavailable on the connected instance
 */
export function shouldRemoveTool(
  toolName: string,
  allActions: string[],
  unavailable: ActionNames = NO_ACTIONS,
): boolean {
  const deniedActions = removedActions(toolName, unavailable);
  if (deniedActions.size === 0) {
    return false;
  }

  const allowedActions = allActions.filter((action) => !deniedActions.has(action.toLowerCase()));
  return allowedActions.length === 0;
}

/**
 * A client schema, discriminated or flat, without the given lowercase actions; undefined when
 * no action is left. The operator's denials were already applied when the schema was built.
 */
export function withoutSchemaActions(
  toolName: string,
  schema: Record<string, unknown>,
  actions: ActionNames,
): Record<string, unknown> | undefined {
  const json = schema as JSONSchema;
  const offered = extractActionsFromSchema(json);
  if (actions.size === 0 || offered.length === 0) return schema;
  if (offered.every((action) => actions.has(action.toLowerCase()))) return undefined;
  return json.oneOf
    ? dropUnionActions(json, toolName, actions)
    : dropFlatActions(json, toolName, actions);
}

/** Whether a union branch serves `action`: true for a branch without an action literal. */
function branchServesAction(branch: unknown, action: string): boolean {
  const property = (branch as { properties?: { action?: { const?: unknown; enum?: unknown } } })
    ?.properties?.action;
  if (property?.const !== undefined) return property.const === action;
  if (Array.isArray(property?.enum)) return property.enum.includes(action);
  return true;
}

/**
 * Property names a JSON schema declares. With `action`, a discriminated union contributes
 * only the branches of that action, as its parse keeps only their fields; without it, every
 * branch.
 */
export function declaredArgumentNames(
  schema: unknown,
  action?: string,
  names = new Set<string>(),
): Set<string> {
  if (typeof schema !== 'object' || schema === null) return names;
  const node = schema as { properties?: unknown; oneOf?: unknown; anyOf?: unknown };
  if (typeof node.properties === 'object' && node.properties !== null) {
    for (const name of Object.keys(node.properties)) names.add(name);
  }
  for (const branches of [node.oneOf, node.anyOf]) {
    if (!Array.isArray(branches)) continue;
    for (const branch of branches) {
      if (action === undefined || branchServesAction(branch, action))
        declaredArgumentNames(branch, action, names);
    }
  }
  return names;
}

/**
 * Extract action list from a JSON schema
 */
export function extractActionsFromSchema(inputSchema: JSONSchema): string[] {
  // Check flat schema
  if (inputSchema.properties?.action?.enum) {
    return inputSchema.properties.action.enum;
  }

  // Check discriminated union
  if (inputSchema.oneOf) {
    const actions: string[] = [];
    for (const branch of inputSchema.oneOf) {
      const actionProp = branch.properties?.action;
      if (actionProp?.const) {
        actions.push(actionProp.const);
      } else if (actionProp?.enum?.[0]) {
        actions.push(actionProp.enum[0]);
      }
    }
    return actions;
  }

  return [];
}
