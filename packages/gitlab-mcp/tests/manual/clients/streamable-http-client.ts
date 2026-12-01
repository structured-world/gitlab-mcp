/**
 * Streamable HTTP MCP Client for testing
 */

import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Transport } from '@modelcontextprotocol/client';
import { BaseTestClient } from './client.js';

export class StreamableHTTPTestClient extends BaseTestClient {
  protected readonly transportLabel = 'Streamable HTTP';

  protected createTransport(url: string): Transport {
    return new StreamableHTTPClientTransport(new URL(url));
  }
}
