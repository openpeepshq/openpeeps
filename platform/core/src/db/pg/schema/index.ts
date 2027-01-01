export * from './documents';
export * from './edges';
export * from './analytics';
export * from './calendarFeedTokens';
export * from './auditLogs';
export * from './oauth';
export * from './federation';

import * as documents from './documents';
import * as edges from './edges';
import * as analytics from './analytics';
import * as calendarFeedTokens from './calendarFeedTokens';
import * as auditLogs from './auditLogs';
import * as oauth from './oauth';
import * as federation from './federation';

export const schema = {
  ...documents,
  ...edges,
  ...analytics,
  ...calendarFeedTokens,
  ...auditLogs,
  ...oauth,
  ...federation,
};

export type Schema = typeof schema;
