/**
 * Flattens a position object into form-encoded fields with bracket notation.
 * GitLab API expects: position[base_sha]=xxx, position[line_range][start][line_code]=xxx,
 * NOT: position={"base_sha":"xxx","head_sha":"xxx"}. Absent fields are left out.
 *
 * @see https://docs.gitlab.com/ee/api/discussions.html#create-a-new-thread-in-the-merge-request-diff
 */
export function flattenPositionToFormFields(
  body: Record<string, unknown>,
  position: Record<string, unknown>,
): void {
  addFields(body, 'position', position);
}

/** Adds each present field of `value` under `prefix`, nested objects as deeper brackets. */
function addFields(
  body: Record<string, unknown>,
  prefix: string,
  value: Record<string, unknown>,
): void {
  for (const [key, field] of Object.entries(value)) {
    if (field === undefined || field === null) continue;
    const name = `${prefix}[${key}]`;
    if (typeof field === 'object' && !Array.isArray(field)) {
      addFields(body, name, field as Record<string, unknown>);
    } else {
      body[name] = field;
    }
  }
}
