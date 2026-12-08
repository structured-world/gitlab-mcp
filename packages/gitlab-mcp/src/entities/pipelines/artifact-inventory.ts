import * as z from 'zod';
import { gitlab, GitLabApiError } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { encodeApiSegment } from '../../utils/api-path';
import { projectInCallScope } from '../../configuration/call-scope';
import { instanceAtLeast } from '../instance-version';
import { REPORT_TYPES, REPORT_TYPE_MIN_VERSION } from './artifact-report';
import type { BrowsePipelinesInput } from './schema-readonly';

type InventoryInput = Extract<BrowsePipelinesInput, { action: 'artifacts' }>;

/** Trigger jobs read for downstream targets: one page, the API's largest. */
const BRIDGE_PAGE = 100;

/**
 * Entries that are not artifacts to read: the job log, which `logs` reads, and the index
 * GitLab keeps of the archive's entries.
 */
const NOT_INVENTORIED: ReadonlySet<string> = new Set(['trace', 'metadata']);
const REPORTS: ReadonlySet<string> = new Set(REPORT_TYPES);

const ArtifactSchema = z.object({
  file_type: z.string(),
  filename: z.string().nullish(),
  file_format: z.string().nullish(),
  size: z.number().nullish(),
});
const JobSchema = z.object({
  id: z.number(),
  name: z.string(),
  stage: z.string(),
  status: z.string(),
  web_url: z.string(),
  artifacts: z.array(ArtifactSchema).nullish(),
  artifacts_expire_at: z.string().nullish(),
});
const BridgeSchema = z.object({
  id: z.number(),
  name: z.string(),
  status: z.string(),
  downstream_pipeline: z.object({ id: z.number(), project_id: z.number() }).nullish(),
});
const PipelineSchema = z.object({ id: z.number(), status: z.string(), web_url: z.string() });

/**
 * How artifact_file reads an entry: a report by its type, or a file of the archive by a
 * path the caller names, since the archive's entries are not listed here.
 */
type ReadWith = 'report_type' | 'artifact_path' | null;

interface InventoryArtifact {
  file_type: string;
  filename: string | null;
  file_format: string | null;
  size: number | null;
  read_with: ReadWith;
}

interface InventoryJob {
  job_id: string;
  name: string;
  stage: string;
  status: string;
  web_url: string;
  /** As GitLab reports it: a past time does not prove the files are gone. */
  artifacts_expire_at: string | null;
  artifacts: InventoryArtifact[];
}

interface Bridge {
  job_id: string;
  name: string;
  status: string;
}

/** A pipeline a trigger job started, or why it is not one to read; the latter names none. */
type DownstreamTarget =
  | { bridge: Bridge; project_id: string; pipeline_id: string; status: string; web_url: string }
  | {
      bridge: Bridge;
      unavailable: 'no_downstream_pipeline' | 'out_of_scope' | 'not_visible' | 'unreadable';
    };

export interface ArtifactInventory {
  project_id: string;
  pipeline_id: string;
  jobs: InventoryJob[];
  /** Jobs of this page, those without artifacts included. */
  jobs_listed: number;
  /** The page to ask for next; set even when this page had no artifacts. */
  next_page: number | null;
  downstream?: DownstreamTarget[];
  /** False when the pipeline has more trigger jobs than were read. */
  downstream_complete?: boolean;
}

function readWith(fileType: string, reportsByType: boolean): ReadWith {
  if (fileType === 'archive') return 'artifact_path';
  return reportsByType && REPORTS.has(fileType) ? 'report_type' : null;
}

function inventoryJob(row: z.infer<typeof JobSchema>, reportsByType: boolean): InventoryJob {
  return {
    job_id: String(row.id),
    name: row.name,
    stage: row.stage,
    status: row.status,
    web_url: row.web_url,
    artifacts_expire_at: row.artifacts_expire_at ?? null,
    artifacts: (row.artifacts ?? [])
      .filter((artifact) => !NOT_INVENTORIED.has(artifact.file_type))
      .map((artifact) => ({
        file_type: artifact.file_type,
        filename: artifact.filename ?? null,
        file_format: artifact.file_format ?? null,
        size: artifact.size ?? null,
        read_with: readWith(artifact.file_type, reportsByType),
      })),
  };
}

function parsed<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`GitLab returned an unexpected ${what}`);
  return result.data;
}

/**
 * Where one trigger job leads. A target outside the call's scope or hidden from the
 * caller is reported by its trigger job alone, so nothing about it leaks.
 */
async function downstreamTarget(
  row: z.infer<typeof BridgeSchema>,
  inScope: (projectId: string) => Promise<boolean>,
): Promise<DownstreamTarget> {
  const bridge = { job_id: String(row.id), name: row.name, status: row.status };
  const child = row.downstream_pipeline;
  if (!child) return { bridge, unavailable: 'no_downstream_pipeline' };
  const projectId = String(child.project_id);
  try {
    if (!(await inScope(projectId))) return { bridge, unavailable: 'out_of_scope' };
    const pipeline = parsed(
      PipelineSchema,
      await gitlab.get(
        `projects/${encodeApiSegment(projectId)}/pipelines/${encodeApiSegment(String(child.id))}`,
      ),
      'pipeline',
    );
    return {
      bridge,
      project_id: projectId,
      pipeline_id: String(pipeline.id),
      status: pipeline.status,
      web_url: pipeline.web_url,
    };
  } catch (error) {
    const hidden = error instanceof GitLabApiError && [403, 404].includes(error.status);
    return { bridge, unavailable: hidden ? 'not_visible' : 'unreadable' };
  }
}

/**
 * One page of a pipeline's jobs with the artifacts each uploaded, from the job listing's own
 * metadata: no archive is downloaded and no log is read.
 */
export async function listPipelineArtifacts(input: InventoryInput): Promise<ArtifactInventory> {
  const base = `projects/${normalizeProjectId(input.project_id)}/pipelines/${encodeApiSegment(input.pipeline_id)}`;
  const page = await gitlab.getPage<unknown>(`${base}/jobs`, {
    query: {
      per_page: input.per_page,
      page: input.page ?? 1,
      ...(input.include_retried ? { include_retried: true } : {}),
    },
  });
  const rows = parsed(z.array(JobSchema), page.items, 'job listing');
  const reportsByType = instanceAtLeast(REPORT_TYPE_MIN_VERSION);
  const inventory: ArtifactInventory = {
    project_id: input.project_id,
    pipeline_id: input.pipeline_id,
    jobs: rows
      .map((row) => inventoryJob(row, reportsByType))
      .filter((job) => job.artifacts.length > 0),
    jobs_listed: rows.length,
    next_page: page.nextPage,
  };
  if (!input.downstream_targets) return inventory;

  // A superseded trigger's pipeline holds artifacts too. The bridges endpoint does not
  // declare include_retried, but its job finder honours it.
  const bridges = await gitlab.getPage<unknown>(`${base}/bridges`, {
    query: {
      per_page: BRIDGE_PAGE,
      page: 1,
      ...(input.include_retried ? { include_retried: true } : {}),
    },
  });
  const triggers = parsed(z.array(BridgeSchema), bridges.items, 'trigger job listing');
  // Triggers into one project share its scope check.
  const checks = new Map<string, Promise<boolean>>();
  const inScope = (projectId: string): Promise<boolean> => {
    let check = checks.get(projectId);
    if (!check) {
      check = projectInCallScope(projectId);
      checks.set(projectId, check);
    }
    return check;
  };
  return {
    ...inventory,
    downstream: await Promise.all(triggers.map((row) => downstreamTarget(row, inScope))),
    downstream_complete: bridges.nextPage === null,
  };
}
