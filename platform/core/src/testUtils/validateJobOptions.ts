import { Job, type JobsOptions } from 'bullmq';

/**
 * Runs BullMQ's own option check, so tests with a mocked queue still reject
 * what a real `queue.add` rejects (e.g. a custom job id containing `:`).
 */
export const validateJobOptions = (opts: JobsOptions): void =>
  Job.prototype['validateOptions'].call({ opts } as Job, {} as never);
