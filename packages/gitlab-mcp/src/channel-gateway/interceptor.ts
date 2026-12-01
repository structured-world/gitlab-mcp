/**
 * Gateway interceptor (issue #483): the single forward-path hook. Every tool
 * call is forwarded verbatim to the downstream gitlab-mcp; when the result is a
 * non-final CI resource, a watch is registered (deduplicated) that polls jobs
 * and emits channel events. Kept free of MCP wiring so it is unit-testable with
 * a fake `forward` — the MCP adapter (gateway.ts) supplies the real transport.
 */
import {
  detectWatchable,
  WatchManager,
  type JobState,
  type WatchEvent,
  type WatchTarget,
} from './watch';
import { parseDeployments, parseJobs, parseToolResult } from './format';

/** Injected I/O: downstream forwarding and channel delivery. */
export interface InterceptorDeps {
  /** Forward a tool call to the downstream gitlab-mcp and return its raw result. */
  forward: (name: string, args: unknown) => Promise<unknown>;
  /** Deliver a watch event to the channel. */
  emit: (event: WatchEvent) => void;
  /** Poll interval for watches in ms (default 10s). */
  pollMs?: number;
  /** Hard cap per watch in ms (default 1h). */
  maxDurationMs?: number;
}

/** Pull the project identifier out of a tool call's args (path or numeric id). */
export function extractProjectId(args: unknown): string {
  if (args && typeof args === 'object') {
    const p = (args as Record<string, unknown>).project_id;
    if (typeof p === 'string') return p;
    if (typeof p === 'number') return String(p);
  }
  return '';
}

/** The account a tool call named in its `account` argument, if any. */
function extractAccount(args: unknown): string | undefined {
  if (!args || typeof args !== 'object') return undefined;
  const account = (args as Record<string, unknown>).account;
  return typeof account === 'string' && account !== '' ? account : undefined;
}

export class Interceptor {
  private readonly watches: WatchManager;
  private readonly pollMs: number;
  private readonly maxDurationMs: number;

  constructor(private readonly deps: InterceptorDeps) {
    this.pollMs = deps.pollMs ?? 10_000;
    this.maxDurationMs = deps.maxDurationMs ?? 3_600_000;
    this.watches = new WatchManager({
      pollJobs: (t) => this.pollJobs(t),
      emit: deps.emit,
      onError: (t, error) => {
        process.stderr.write(
          `[channel-gateway] watch ${WatchManager.key(t)} stopped on poll error: ${String(error)}\n`,
        );
      },
    });
  }

  /** Number of active watches (introspection/tests). */
  get activeWatches(): number {
    return this.watches.size;
  }

  /**
   * Re-query a watched resource through the same downstream path, normalized to
   * JobState[]. Pipelines poll their jobs; deployments poll the deployment list
   * and project the watched id into a single pseudo-job.
   */
  private async pollJobs(target: WatchTarget): Promise<JobState[]> {
    // The poll reads the resource on the account the originating call worked with.
    const account = target.account === undefined ? {} : { account: target.account };
    if (target.kind === 'deployment') {
      const result = await this.deps.forward('browse_environments', {
        action: 'list_deployments',
        project_id: target.projectId,
        order_by: 'id',
        sort: 'desc',
        ...account,
      });
      return parseDeployments(result).filter((d) => d.id === target.id);
    }
    const result = await this.deps.forward('browse_pipelines', {
      action: 'jobs',
      project_id: target.projectId,
      pipeline_id: target.id,
      ...account,
    });
    return parseJobs(result);
  }

  /**
   * Forward one tool call, then arm a watch if the result is a non-final CI
   * resource. The watch runs fire-and-forget; the original result is returned
   * unchanged so the agent sees exactly what the downstream produced.
   */
  async handleCall(name: string, args: unknown): Promise<unknown> {
    const result = await this.deps.forward(name, args);
    const detected = detectWatchable(extractProjectId(args), parseToolResult(result));
    const account = extractAccount(args);
    const target = detected && account !== undefined ? { ...detected, account } : detected;
    if (target && !this.watches.has(target)) {
      // Detached: the watch outlives this call. Poll failures are already drained
      // through onError inside the watch; this .catch is the last-resort net for
      // anything else (e.g. an emit throwing) so a background watch can never
      // surface as an unhandled rejection and crash the gateway.
      this.watches
        .watch(target, { pollMs: this.pollMs, maxDurationMs: this.maxDurationMs })
        .catch((error: unknown) => {
          process.stderr.write(
            `[channel-gateway] watch ${WatchManager.key(target)} failed: ${String(error)}\n`,
          );
        });
    }
    return result;
  }

  /** Cancel all watches (session end / shutdown). */
  shutdown(): void {
    this.watches.cancelAll();
  }
}
