/**
 * Scope Enforcer - enforces project/namespace/group restrictions
 *
 * When a project config defines a scope, the ScopeEnforcer ensures
 * that all operations are limited to the allowed projects/namespaces/groups.
 *
 * Security model:
 * - Scope is ADDITIVE RESTRICTION only - can only narrow, never expand
 * - Applied at tool invocation time, not registration time
 * - Throws clear error when operation would exceed scope
 */

import { ProjectPreset, ScopeConfig } from './types';
import { logDebug, logWarn } from '../logger';
import { canonicalProjectPath } from '../utils/api-path';

// Re-export ScopeConfig for backward compatibility
export type { ScopeConfig } from './types';

/**
 * Error thrown when an operation exceeds the allowed scope
 */
export class ScopeViolationError extends Error {
  constructor(
    public readonly attemptedTarget: string,
    public readonly allowedScope: ScopeConfig,
  ) {
    const scopeDescription = getScopeDescription(allowedScope);
    super(`Operation on '${attemptedTarget}' is outside the allowed scope (${scopeDescription})`);
    this.name = 'ScopeViolationError';
  }
}

/**
 * Get a human-readable description of the scope
 */
function getScopeDescription(scope: ScopeConfig): string {
  const parts: string[] = [];

  if (scope.project) {
    parts.push(`project: ${scope.project}`);
  }
  if (scope.group) {
    const subgroupSuffix = scope.includeSubgroups !== false ? '/*' : '';
    parts.push(`group: ${scope.group}${subgroupSuffix}`);
  }
  if (scope.namespace) {
    parts.push(`namespace: ${scope.namespace}/*`);
  }
  if (scope.projects && scope.projects.length > 0) {
    if (scope.projects.length <= 3) {
      parts.push(`projects: ${scope.projects.join(', ')}`);
    } else {
      parts.push(`${scope.projects.length} allowed projects`);
    }
  }
  if (scope.groups && scope.groups.length > 0) {
    if (scope.groups.length <= 3) {
      parts.push(`groups: ${scope.groups.join(', ')}`);
    } else {
      parts.push(`${scope.groups.length} allowed groups`);
    }
  }

  return parts.length > 0 ? parts.join('; ') : 'unrestricted';
}

/**
 * Normalize a project path for comparison
 *
 * - Decodes a URL-encoded path ("group%2Fproject"), which tools accept as well
 * - Removes leading/trailing slashes
 * - Converts to lowercase
 * - Handles numeric IDs (returns as-is)
 */
function normalizeProjectPath(path: string): string {
  const trimmed = trimSlashes(canonicalProjectPath(path));
  // If it's a numeric ID, return as-is
  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed.toLowerCase();
}

/**
 * The path without leading and trailing slashes, in one pass: a pattern anchored at the end
 * backtracks over every run of slashes inside a path a caller supplies.
 */
function trimSlashes(path: string): string {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === '/') start++;
  while (end > start && path[end - 1] === '/') end--;
  return path.slice(start, end);
}

/** A namespace identity canonicalized before a scope or namespace lookup. */
export function decodePath(path: string): string {
  return canonicalProjectPath(path);
}

/**
 * Check if a path matches a namespace (used for both projects and groups)
 *
 * Examples:
 * - "mygroup/project" matches namespace "mygroup"
 * - "mygroup/subgroup/project" matches namespace "mygroup"
 * - "mygroup/subgroup/project" matches namespace "mygroup/subgroup"
 * - "other/project" does NOT match namespace "mygroup"
 */
export function isInNamespace(projectPath: string, namespace: string): boolean {
  const normalizedProject = normalizeProjectPath(projectPath);
  const normalizedNamespace = normalizeProjectPath(namespace);

  // Project must start with namespace followed by /
  return (
    normalizedProject === normalizedNamespace ||
    normalizedProject.startsWith(normalizedNamespace + '/')
  );
}

/**
 * Scope Enforcer class
 *
 * Enforces project/namespace/group restrictions defined in project config.
 * Use isAllowed()/isGroupAllowed() to check before operations,
 * or enforce()/enforceGroup() to throw on violation.
 */
export class ScopeEnforcer {
  private readonly scope: ScopeConfig;
  private readonly allowedProjectsSet: Set<string>;
  private readonly allowedGroupsSet: Set<string>;
  private readonly includeSubgroups: boolean;
  private readonly namespace?: string;

  constructor(scope: ScopeConfig) {
    this.scope = scope;
    this.includeSubgroups = scope.includeSubgroups !== false; // Default true
    this.namespace = scope.namespace ? normalizeProjectPath(scope.namespace) : undefined;

    // Initialize allowed projects set
    this.allowedProjectsSet = new Set((scope.projects ?? []).map((p) => normalizeProjectPath(p)));

    // Add single project to set if specified
    if (scope.project) {
      this.allowedProjectsSet.add(normalizeProjectPath(scope.project));
    }

    // Initialize allowed groups set
    this.allowedGroupsSet = new Set((scope.groups ?? []).map((g) => normalizeProjectPath(g)));

    // Add single group to set if specified
    if (scope.group) {
      this.allowedGroupsSet.add(normalizeProjectPath(scope.group));
    }

    logDebug('ScopeEnforcer initialized', {
      scope: getScopeDescription(scope),
      allowedProjectsCount: this.allowedProjectsSet.size,
      allowedGroupsCount: this.allowedGroupsSet.size,
      includeSubgroups: this.includeSubgroups,
    });
  }

  /**
   * Create a ScopeEnforcer from a ProjectPreset
   * Returns null if preset has no scope restrictions
   */
  static fromPreset(preset: ProjectPreset): ScopeEnforcer | null {
    if (!preset.scope) {
      return null;
    }
    return new ScopeEnforcer(preset.scope);
  }

  /**
   * Check if a project path is within the allowed scope
   *
   * @param projectPath Project path or ID to check (e.g., "group/project" or "123")
   * @returns true if allowed, false if outside scope
   */
  isAllowed(projectPath: string): boolean {
    let normalized: string;
    try {
      normalized = normalizeProjectPath(projectPath);
    } catch {
      return false;
    }
    // If no project restrictions are defined, allow all projects
    if (!this.hasProjectRestrictions()) {
      return true;
    }

    // Check explicit project list (includes single project from scope.project if set)
    if (this.allowedProjectsSet.size > 0 && this.allowedProjectsSet.has(normalized)) {
      return true;
    }

    // Check namespace
    if (
      this.namespace &&
      (normalized === this.namespace || normalized.startsWith(this.namespace + '/'))
    ) {
      return true;
    }

    // Check if project is within an allowed group (when group scope is set)
    if (this.allowedGroupsSet.size > 0) {
      for (const allowedGroup of this.allowedGroupsSet) {
        if (this.includeSubgroups) {
          // Project must be in group or its subgroups
          if (normalized === allowedGroup || normalized.startsWith(allowedGroup + '/')) {
            return true;
          }
        } else {
          // Project must be directly in group (first-level only)
          const parts = normalized.split('/');
          if (parts.length >= 2) {
            const projectGroup = parts.slice(0, -1).join('/');
            if (projectGroup === allowedGroup) {
              return true;
            }
          }
        }
      }
    }

    // Check if numeric ID is in allowed projects (can't validate without API call)
    // For security, we deny numeric IDs unless they're in the explicit list
    if (/^\d+$/.test(normalized)) {
      logWarn('Numeric project ID not in allowed scope - denying access', {
        projectId: normalized,
      });
      return false;
    }

    return false;
  }

  /**
   * Check if a group path is within the allowed scope
   *
   * @param groupPath Group path or ID to check (e.g., "mygroup" or "parent/child")
   * @returns true if allowed, false if outside scope
   */
  isGroupAllowed(groupPath: string): boolean {
    let normalized: string;
    try {
      normalized = normalizeProjectPath(groupPath);
    } catch {
      return false;
    }
    // Without group restrictions, any group only when nothing is restricted: a scope of
    // projects reaches no group.
    if (!this.hasGroupRestrictions()) {
      return !this.hasProjectRestrictions();
    }

    // Check explicit group list (includes single group from scope.group if set)
    if (this.allowedGroupsSet.size > 0 && this.allowedGroupsSet.has(normalized)) {
      return true;
    }

    // Check if group is a subgroup of an allowed group (when includeSubgroups is true)
    if (this.includeSubgroups && this.allowedGroupsSet.size > 0) {
      for (const allowedGroup of this.allowedGroupsSet) {
        if (normalized === allowedGroup || normalized.startsWith(allowedGroup + '/')) {
          return true;
        }
      }
    }

    // Check namespace (groups in namespace are allowed)
    if (
      this.namespace &&
      (normalized === this.namespace || normalized.startsWith(this.namespace + '/'))
    ) {
      return true;
    }

    // Check if numeric ID is in allowed groups (can't validate without API call)
    // For security, we deny numeric IDs unless they're in the explicit list
    if (/^\d+$/.test(normalized)) {
      logWarn('Numeric group ID not in allowed scope - denying access', { groupId: normalized });
      return false;
    }

    return false;
  }

  /**
   * Enforce project scope restriction, throwing if violated
   *
   * @param projectPath Project path to check
   * @throws ScopeViolationError if outside allowed scope
   */
  enforce(projectPath: string): void {
    if (!this.isAllowed(projectPath)) {
      logWarn('Project scope violation attempted', {
        attempted: projectPath,
        scope: getScopeDescription(this.scope),
      });
      throw new ScopeViolationError(projectPath, this.scope);
    }
  }

  /**
   * Enforce group scope restriction, throwing if violated
   *
   * @param groupPath Group path to check
   * @throws ScopeViolationError if outside allowed scope
   */
  enforceGroup(groupPath: string): void {
    if (!this.isGroupAllowed(groupPath)) {
      logWarn('Group scope violation attempted', {
        attempted: groupPath,
        scope: getScopeDescription(this.scope),
      });
      throw new ScopeViolationError(groupPath, this.scope);
    }
  }

  /**
   * Whether every subgroup of the group, and every project in them, is in scope: the
   * group lies under the scope's namespace, or under one of its groups with subgroups.
   */
  coversSubgroupsOf(groupPath: string): boolean {
    if (!this.hasRestrictions()) return true;
    let normalized: string;
    try {
      normalized = normalizeProjectPath(groupPath);
    } catch {
      return false;
    }
    const under = (root: string) => normalized === root || normalized.startsWith(`${root}/`);
    if (this.namespace && under(this.namespace)) return true;
    return this.includeSubgroups && [...this.allowedGroupsSet].some(under);
  }

  /** Whether the scope lists this numeric id itself, as a project or a group it may name. */
  listsId(id: string, kind: NumericTargetKind): boolean {
    return (
      (kind !== 'group' && this.allowedProjectsSet.has(id)) ||
      (kind !== 'project' && this.allowedGroupsSet.has(id))
    );
  }

  /**
   * Get the scope configuration
   */
  getScope(): ScopeConfig {
    return this.scope;
  }

  /**
   * Get scope description for display
   */
  getScopeDescription(): string {
    return getScopeDescription(this.scope);
  }

  /**
   * Check if scope has any project restrictions
   */
  hasProjectRestrictions(): boolean {
    const hasProject = Boolean(this.scope.project);
    const hasNamespace = Boolean(this.scope.namespace);
    const hasProjects = Boolean(this.scope.projects && this.scope.projects.length > 0);
    const hasGroup = Boolean(this.scope.group);
    const hasGroups = Boolean(this.scope.groups && this.scope.groups.length > 0);
    // Groups also restrict projects (projects must be within allowed groups)
    return hasProject || hasNamespace || hasProjects || hasGroup || hasGroups;
  }

  /**
   * Check if scope has any group restrictions
   */
  hasGroupRestrictions(): boolean {
    const hasGroup = Boolean(this.scope.group);
    const hasNamespace = Boolean(this.scope.namespace);
    const hasGroups = Boolean(this.scope.groups && this.scope.groups.length > 0);
    return hasGroup || hasNamespace || hasGroups;
  }

  /**
   * Check if scope has any restrictions (projects or groups)
   */
  hasRestrictions(): boolean {
    return this.hasProjectRestrictions() || this.hasGroupRestrictions();
  }
}

/**
 * A project or group identifier as the tool will use it: tool schemas coerce a JSON
 * number id to its string form, so a number is checked exactly like that string.
 */
function identifierOf(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

/**
 * Arguments that name a project. Destinations count too: a cross-project merge request or
 * job token target, and the project a commit starts from, whose files it brings in. So does
 * the custom template a new project is copied from.
 */
const PROJECT_FIELDS = [
  'project_id',
  'projectId',
  'project',
  'namespace',
  'namespacePath',
  'fullPath',
  'target_project_id',
  'start_project',
  'template_project_id',
];

/** Of those, the ones that name a project or a group (labels, wiki, milestones of either). */
const PROJECT_OR_GROUP_FIELDS: ReadonlySet<string> = new Set([
  'namespace',
  'namespacePath',
  'fullPath',
]);

/**
 * Arguments that name a group. Destinations count too: a fork's target namespace, a job
 * token target group, a new subgroup's parent, and a namespace read by id or path. So does
 * the group holding the custom templates a new project is copied from.
 */
const GROUP_FIELDS = [
  'group_id',
  'groupId',
  'group',
  'target_group_id',
  'parent_id',
  'namespace_path',
  'namespace_id',
  'template_group_id',
];

/** Whether a declared target was supplied, including an invalid value that must be validated. */
export function hasExplicitScopeTarget(
  args: Record<string, unknown>,
  declared: ReadonlySet<string>,
): boolean {
  for (const field of PROJECT_FIELDS) {
    if (declared.has(field) && args[field] !== undefined) return true;
  }
  for (const field of GROUP_FIELDS) {
    if (declared.has(field) && args[field] !== undefined) return true;
  }
  return false;
}

/**
 * Extract project path from tool arguments
 *
 * Tools may specify project in different ways:
 * - project_id: "group/project" or "123"
 * - namespace: "group/project"
 * - projectId: "group/project"
 *
 * @param args Tool arguments object
 * @returns Array of project paths found in arguments
 */
export function extractProjectsFromArgs(args: Record<string, unknown>): string[] {
  const projects: string[] = [];
  for (const field of PROJECT_FIELDS) {
    const id = identifierOf(args[field]);
    if (id) projects.push(id);
  }
  return projects;
}

/**
 * Extract group path from tool arguments
 *
 * Tools may specify group in different ways:
 * - group_id: "mygroup" or "parent/child" or "123"
 * - groupId: "mygroup"
 * - group: "mygroup"
 *
 * @param args Tool arguments object
 * @returns Array of group paths found in arguments
 */
export function extractGroupsFromArgs(args: Record<string, unknown>): string[] {
  const groups: string[] = [];
  for (const field of GROUP_FIELDS) {
    const id = identifierOf(args[field]);
    if (id) groups.push(id);
  }
  return groups;
}

/** What a target argument may name. */
export type NumericTargetKind = 'project' | 'group' | 'either';

/** Every argument naming a project or group, with what it may name, as the scope check reads it. */
export function argumentTargets(
  args: Record<string, unknown>,
): Array<{ field: string; id: string; kind: NumericTargetKind }> {
  const found: Array<{ field: string; id: string; kind: NumericTargetKind }> = [];
  const add = (field: string, kind: NumericTargetKind): void => {
    const id = identifierOf(args[field]);
    if (id) found.push({ field, id, kind });
  };
  for (const field of PROJECT_FIELDS) {
    add(field, PROJECT_OR_GROUP_FIELDS.has(field) ? 'either' : 'project');
  }
  for (const field of GROUP_FIELDS) add(field, 'group');
  return found;
}

/**
 * Every argument naming its project or group by numeric id. A scope is saved as paths, so
 * these are resolved to paths before the check, which compares paths only.
 */
export function numericTargets(
  args: Record<string, unknown>,
): Array<{ field: string; id: string; kind: NumericTargetKind }> {
  return argumentTargets(args).filter(({ id }) => /^\d+$/.test(id));
}

/**
 * Enforce scope on tool arguments
 *
 * Checks all project-related and group-related fields in arguments against the scope.
 *
 * @param enforcer ScopeEnforcer instance
 * @param args Tool arguments
 * @throws ScopeViolationError if any project or group is outside scope
 */
export function enforceArgsScope(enforcer: ScopeEnforcer, args: Record<string, unknown>): void {
  // Check project paths; an argument that may name a group passes as an allowed group too
  for (const field of PROJECT_FIELDS) {
    const id = identifierOf(args[field]);
    if (!id) continue;
    if (PROJECT_OR_GROUP_FIELDS.has(field) && enforcer.isGroupAllowed(id)) continue;
    enforcer.enforce(id);
  }

  // Check group paths
  const groups = extractGroupsFromArgs(args);
  for (const group of groups) {
    enforcer.enforceGroup(group);
  }
}
