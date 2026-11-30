import { z } from 'zod';
import { gitlab, toQuery } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import type { BrowsePipelinesInput } from './schema-readonly';

type SchedulesInput = Extract<BrowsePipelinesInput, { action: 'schedules' }>;

/**
 * A pipeline schedule as GitLab lists it. Newer releases add the schedule's inputs with
 * their values for users allowed to read them; only the input names are kept.
 */
const PipelineScheduleSchema = z.object({
  id: z.number(),
  description: z.string().nullish(),
  ref: z.string().nullish(),
  cron: z.string().nullish(),
  cron_timezone: z.string().nullish(),
  next_run_at: z.string().nullish(),
  active: z.boolean().nullish(),
  created_at: z.string().nullish(),
  updated_at: z.string().nullish(),
  owner: z.object({ id: z.number(), username: z.string(), name: z.string().nullish() }).nullish(),
  inputs: z.array(z.object({ name: z.string() })).nullish(),
});

const PipelineScheduleListSchema = z.array(PipelineScheduleSchema);

type PipelineSchedule = z.infer<typeof PipelineScheduleSchema>;

/** The schedule's definition without input or variable values. */
function compactSchedule(schedule: PipelineSchedule): Record<string, unknown> {
  const { inputs, owner, ...definition } = schedule;
  return {
    ...definition,
    owner: owner ? { id: owner.id, username: owner.username, name: owner.name } : null,
    ...(inputs && inputs.length > 0 ? { input_names: inputs.map((input) => input.name) } : {}),
  };
}

/** Lists one page of a project's pipeline schedule definitions. */
export async function listPipelineSchedules(input: SchedulesInput): Promise<unknown> {
  const { project_id, schedule_scope, per_page, page } = input;
  const response = await gitlab.get(
    `projects/${normalizeProjectId(project_id)}/pipeline_schedules`,
    { query: toQuery({ scope: schedule_scope, per_page, page }, []) },
  );
  const parsed = PipelineScheduleListSchema.safeParse(response);
  if (!parsed.success) {
    throw new Error(`Unexpected pipeline schedules response: ${parsed.error.message}`);
  }
  return parsed.data.map(compactSchedule);
}
