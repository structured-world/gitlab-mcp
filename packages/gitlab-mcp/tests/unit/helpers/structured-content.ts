/**
 * The protocol types `structuredContent` as any JSON value; this server always returns an
 * object envelope. Asserts that shape and returns it for property reads.
 */
export function structuredObject(result: { structuredContent?: unknown }): Record<string, unknown> {
  const content = result.structuredContent;
  if (typeof content !== 'object' || content === null || Array.isArray(content)) {
    throw new Error(`Expected an object structuredContent, got ${JSON.stringify(content)}`);
  }
  return content as Record<string, unknown>;
}
