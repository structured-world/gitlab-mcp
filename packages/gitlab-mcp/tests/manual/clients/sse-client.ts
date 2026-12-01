/**
 * SSE MCP Client for testing
 */

import { SSEClientTransport } from "@modelcontextprotocol/client";
import type { Transport } from "@modelcontextprotocol/client";
import { BaseTestClient } from './client.js';

export class SSETestClient extends BaseTestClient {
  protected readonly transportLabel = 'SSE';

  protected createTransport(url: string): Transport {
    return new SSEClientTransport(new URL(url));
  }
}
