/**
 * Unit tests for types.ts: the transport modes the server starts in.
 */

describe('Types Module', () => {
  it('names exactly the stdio and Streamable HTTP transport modes', () => {
    const types = require('../../src/types');

    // The HTTP+SSE transport is gone: a mode for it would select an endpoint that no longer exists.
    expect(types.TransportMode).toEqual({ STDIO: 'stdio', HTTP: 'http' });
  });

  it('does not accept a mode outside the listed ones', () => {
    const types = require('../../src/types');

    const validModes = Object.values(types.TransportMode);
    expect(validModes).not.toContain('sse');
    expect(validModes).not.toContain('dual');
    expect(validModes).not.toContain('');
  });
});
