/**
 * The MCP server object of the session a tool call belongs to, so a tool can ask its own
 * client something (an elicitation) or tell it its tool list changed.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Server } from '@modelcontextprotocol/server';

/**
 * The protocol round of the request: whether it speaks 2026-07-28, where a tool asks its
 * client for input by returning input requests and is called again with the answers, and
 * what that repeated call carries.
 */
export interface RequestRound {
  modern: boolean;
  /** Answers to the input requests of the previous round, untrusted client input. */
  inputResponses?: Record<string, unknown>;
  /** The state the previous round returned, echoed by the client: untrusted as well. */
  requestState?: string;
}

const serverStorage = new AsyncLocalStorage<{
  server: Server;
  signal?: AbortSignal;
  round?: RequestRound;
}>();

/** Run `fn` as part of a request `server` received. */
export function runWithMcpServer<T>(
  server: Server,
  fn: () => T,
  signal?: AbortSignal,
  round?: RequestRound,
): T {
  return serverStorage.run({ server, signal, round }, fn);
}

/** The server whose request is running; undefined outside one. */
export function currentMcpServer(): Server | undefined {
  return serverStorage.getStore()?.server;
}

/** Cancellation and deadline of this request, never another session's call. */
export function currentMcpAbortSignal(): AbortSignal | undefined {
  return serverStorage.getStore()?.signal;
}

/** The protocol round of the running request; undefined outside one. */
export function currentRequestRound(): RequestRound | undefined {
  return serverStorage.getStore()?.round;
}
