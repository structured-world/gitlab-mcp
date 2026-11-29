import { z } from 'zod';
import { gitlab } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { encodeApiSegment } from '../../utils/api-path';
import type { ManagePipelineInput } from './schema';

/** First release with the pipeline metadata endpoint that sets a pipeline's name. */
export const PIPELINE_RENAME_MIN_VERSION = '16.6';

type RenameInput = Extract<ManagePipelineInput, { action: 'rename' }>;

const RenamedPipelineSchema = z.object({ name: z.string().nullish() }).passthrough();

/**
 * Sets a pipeline's name and returns the updated pipeline. GitLab strips the name before
 * storing it, as the schema already has, so the returned name must equal the one sent.
 */
export async function renamePipeline(input: RenameInput): Promise<unknown> {
  const { project_id, pipeline_id, name } = input;
  const pipeline = await gitlab.put(
    `projects/${normalizeProjectId(project_id)}/pipelines/${encodeApiSegment(pipeline_id)}/metadata`,
    { body: { name }, contentType: 'json' },
  );
  const parsed = RenamedPipelineSchema.safeParse(pipeline);
  if (!parsed.success || parsed.data.name !== name) {
    throw new Error(
      `GitLab answered without the new pipeline name '${name}', so the rename was not confirmed.`,
    );
  }
  return parsed.data;
}
