import { apiHook, noPayloadMutation, payloadMutation } from '../helpers';
import type { openpeepsClient } from '@openpeepshq/client';
import type {
  AdminServerStats,
  AnalyticsClicks,
  AnalyticsEngagement,
  AnalyticsGrowth,
  AnalyticsOnboarding,
  AnalyticsOverview,
  AnalyticsReportSettings,
  AnalyticsRetention,
  AuditLogListQuery,
  SuccessFailureResponse,
} from '@openpeepshq/common';
import type { UseQueryResult } from '@tanstack/react-query';

type OpenpeepsClientInstance = ReturnType<typeof openpeepsClient>;
type Query<T> = UseQueryResult<T, SuccessFailureResponse>;

// Split factories (like postFinders) so each ReturnType stays under the TS7056
// .d.ts limit once PublicPost grows (embedded `reposts`).

const adminAccounts = (client: OpenpeepsClientInstance) => ({
  useAccountsList: () => apiHook(client.admin.accounts.list),
  useAccountById: (id: string) =>
    apiHook(client.admin.accounts.findById, { pathParams: { id } }),
  updateAccountAction: payloadMutation(client.admin.accounts.update, [
    ['admin', 'accounts'],
  ]),
  deleteAccountAction: noPayloadMutation(client.admin.accounts.delete, [
    ['admin', 'accounts'],
  ]),
});
type AdminAccounts = ReturnType<typeof adminAccounts>;

const adminBackupsConfig = (client: OpenpeepsClientInstance) => ({
  useBackupsList: () => apiHook(client.admin.backups.list),
  createBackupAction: noPayloadMutation(client.admin.backups.create, [
    ['admin', 'backups'],
  ]),
  restoreBackupAction: payloadMutation(client.admin.backups.restore, [
    ['admin', 'backups'],
  ]),
  useMediaList: () => apiHook(client.admin.media.list),
  deleteMediaAction: noPayloadMutation(client.admin.media.delete, [
    ['admin', 'media'],
  ]),
  useConfigRead: (namespace: string, name: string) =>
    apiHook(client.admin.config.read, { pathParams: { namespace, name } }),
  updateConfigAction: payloadMutation(client.admin.config.update, [
    ['admin', 'config'],
    ['config'],
  ]),
  usei18n: () => apiHook(client.admin.i18n.read),
  updateI18nAction: payloadMutation(client.admin.i18n.update, [
    ['admin', 'i18n'],
  ]),
});
type AdminBackupsConfig = ReturnType<typeof adminBackupsConfig>;

const adminDbInvites = (client: OpenpeepsClientInstance) => ({
  useDbToken: () => apiHook(client.admin.db.token),
  useDbTables: () => apiHook(client.admin.db.tables),
  useDbRows: (table: string, query?: Record<string, string>) =>
    apiHook(client.admin.db.rows, {
      pathParams: { table },
      queryParams: query,
      enabled: !!table,
    }),
  updateDbRowAction: payloadMutation(client.admin.db.updateRow, [
    ['admin', 'db', 'rows'],
  ]),
  runDbSqlAction: payloadMutation(client.admin.db.runSql, [
    ['admin', 'db', 'sql'],
  ]),
  createInviteAction: payloadMutation(client.admin.invites.create, [
    ['invite-links'],
  ]),
  useInvitesList: () => apiHook(client.admin.invites.list),
  updateInviteAction: payloadMutation(client.admin.invites.update, [
    ['invite-links'],
  ]),
  activateInviteAction: noPayloadMutation(client.admin.invites.activate, [
    ['invite-links'],
  ]),
  deactivateInviteAction: noPayloadMutation(client.admin.invites.deactivate, [
    ['invite-links'],
  ]),
  useLogsList: (date?: string, refetchInterval?: number) =>
    apiHook(client.admin.logs.list, {
      queryParams: date ? { date } : undefined,
      refetchInterval,
    }),
});
type AdminDbInvites = ReturnType<typeof adminDbInvites>;

const adminPeopleContent = (client: OpenpeepsClientInstance) => ({
  pinPostGloballyAction: payloadMutation(client.admin.posts.pinGlobally, [
    ['admin', 'posts'],
    ['posts'],
    ['config'],
    ['server'],
  ]),
  announcePostAction: noPayloadMutation(client.admin.posts.announce, [
    ['admin', 'posts'],
    ['posts'],
  ]),
  useProfilesList: () => apiHook(client.admin.profiles.list),
  useProfilesByAccount: (id: string) =>
    apiHook(client.admin.profiles.listByAccount, { pathParams: { id } }),
  deleteProfileAction: noPayloadMutation(client.admin.profiles.delete, [
    ['admin', 'profiles'],
    ['profiles'],
  ]),
  useProfileRoles: (id: string) =>
    apiHook(client.admin.profiles.listRoles, { pathParams: { id } }),
  updateProfileRolesAction: payloadMutation(client.admin.profiles.updateRoles, [
    ['admin', 'profiles'],
    ['profiles'],
  ]),
  useAdminProfileSummary: (id: string) =>
    apiHook(client.admin.profiles.activitySummary, { pathParams: { id } }),
  useRolesList: () => apiHook(client.admin.roles.list),
  createRoleAction: payloadMutation(client.admin.roles.create, [
    ['admin', 'roles'],
  ]),
  updateRoleAction: payloadMutation(client.admin.roles.update, [
    ['admin', 'roles'],
  ]),
  useReportsList: () => apiHook(client.admin.reports.list),
  useReport: (reportId: string) =>
    apiHook(client.admin.reports.findById, { pathParams: { reportId } }),
  resolveReportAction: payloadMutation(client.admin.reports.resolve, [
    ['admin', 'reports'],
  ]),
  reopenReportAction: noPayloadMutation(client.admin.reports.reopen, [
    ['admin', 'reports'],
  ]),
  revealReportAction: payloadMutation(client.admin.reports.reveal, [
    ['admin', 'reports'],
  ]),
  useAllGroupsList: () => apiHook(client.admin.groups.list),
  deleteGroupAction: noPayloadMutation(client.admin.groups.delete, [
    ['admin', 'groups'],
    ['groups'],
  ]),
  useSubscribersList: () => apiHook(client.admin.subscriptions.list),
  cancelSubscriptionAction: noPayloadMutation(
    client.admin.subscriptions.cancelAtPeriodEnd,
    [['admin', 'subscriptions']],
  ),
  cancelSubscriptionNowAction: noPayloadMutation(
    client.admin.subscriptions.cancelImmediately,
    [['admin', 'subscriptions']],
  ),
  refundSubscriptionAction: noPayloadMutation(
    client.admin.subscriptions.refund,
    [['admin', 'subscriptions']],
  ),
});
type AdminPeopleContent = ReturnType<typeof adminPeopleContent>;

type AdminAnalytics = {
  useGeneralStats: () => Query<AdminServerStats>;
  useAnalyticsOverview: (
    query?: Record<string, string>,
  ) => Query<AnalyticsOverview>;
  useAnalyticsGrowth: (
    query?: Record<string, string>,
  ) => Query<AnalyticsGrowth>;
  useAnalyticsEngagement: (
    query?: Record<string, string>,
  ) => Query<AnalyticsEngagement>;
  useAnalyticsOnboarding: (
    query?: Record<string, string>,
  ) => Query<AnalyticsOnboarding>;
  useAnalyticsRetention: (
    query?: Record<string, string>,
  ) => Query<AnalyticsRetention>;
  useAnalyticsClicks: (
    query?: Record<string, string>,
  ) => Query<AnalyticsClicks>;
  useAnalyticsReportSettings: () => Query<AnalyticsReportSettings>;
  // Looser than inferred payloadMutation so PathParams variance does not block
  // the explicit AdminAnalytics annotation needed for TS7056.
  updateAnalyticsReportSettingsAction: (
    defaultPathParams?: undefined,
  ) => (input: AnalyticsReportSettings) => Promise<AnalyticsReportSettings>;
};

const adminAnalytics = (client: OpenpeepsClientInstance): AdminAnalytics => ({
  useGeneralStats: () => apiHook(client.admin.stats.general),
  useAnalyticsOverview: (query?: Record<string, string>) =>
    apiHook(client.admin.analytics.overview, { queryParams: query }),
  useAnalyticsGrowth: (query?: Record<string, string>) =>
    apiHook(client.admin.analytics.growth, { queryParams: query }),
  useAnalyticsEngagement: (query?: Record<string, string>) =>
    apiHook(client.admin.analytics.engagement, { queryParams: query }),
  useAnalyticsOnboarding: (query?: Record<string, string>) =>
    apiHook(client.admin.analytics.onboarding, { queryParams: query }),
  useAnalyticsRetention: (query?: Record<string, string>) =>
    apiHook(client.admin.analytics.retention, { queryParams: query }),
  useAnalyticsClicks: (query?: Record<string, string>) =>
    apiHook(client.admin.analytics.clicks, { queryParams: query }),
  useAnalyticsReportSettings: () =>
    apiHook(client.admin.analytics.reportSettings.read),
  updateAnalyticsReportSettingsAction: payloadMutation(
    client.admin.analytics.reportSettings.update,
    [['admin', 'analytics', 'reportSettings']],
  ) as AdminAnalytics['updateAnalyticsReportSettingsAction'],
});

const adminDiagnostics = (client: OpenpeepsClientInstance) => ({
  useEmailQueueStats: () =>
    apiHook(client.admin.diagnostics.email.queueStats, {
      refetchInterval: 60_000,
    }),
  usePerformanceStats: () =>
    apiHook(client.admin.diagnostics.performance, {
      refetchInterval: 15_000,
    }),
  useLivekitDiagnosis: () => apiHook(client.admin.diagnostics.livekit),
  useJobDetail: (queue: string, jobId: string) =>
    apiHook(client.admin.diagnostics.jobs.jobDetail, {
      pathParams: { queue, jobId },
      enabled: !!queue && !!jobId,
    }),
  sendTestEmailAction: payloadMutation(
    client.admin.configuration.email.sendTest,
    [['admin', 'diagnostics', 'email']],
  ),
  queueTestEmailAction: payloadMutation(
    client.admin.diagnostics.email.queueTest,
    [['admin', 'diagnostics', 'email']],
  ),
  useServiceAccessTokens: () => apiHook(client.admin.serviceAccessTokens.list),
  createServiceAccessTokenAction: payloadMutation(
    client.admin.serviceAccessTokens.create,
    [['admin', 'serviceAccessTokens']],
  ),
  revokeServiceAccessTokenAction: noPayloadMutation(
    client.admin.serviceAccessTokens.revoke,
    [['admin', 'serviceAccessTokens']],
  ),
  useOAuthClients: () => apiHook(client.admin.oauthClients.list),
  createOAuthClientAction: payloadMutation(client.admin.oauthClients.create, [
    ['admin', 'oauth', 'clients'],
  ]),
  deleteOAuthClientAction: noPayloadMutation(client.admin.oauthClients.delete, [
    ['admin', 'oauth', 'clients'],
  ]),
  rotateOAuthClientSecretAction: noPayloadMutation(
    client.admin.oauthClients.rotateSecret,
    [['admin', 'oauth', 'clients']],
  ),
  usePluginsList: () => apiHook(client.admin.plugins.list),
  usePluginStoreCatalog: () => apiHook(client.admin.plugins.store),
  installPluginAction: payloadMutation(client.admin.plugins.install, [
    ['admin', 'plugins'],
  ]),
  uninstallPluginAction: noPayloadMutation(client.admin.plugins.uninstall, [
    ['admin', 'plugins'],
  ]),
  updatePluginStateAction: payloadMutation(client.admin.plugins.update, [
    ['admin', 'plugins'],
  ]),
  reloadPluginsAction: noPayloadMutation(client.admin.plugins.reload, [
    ['admin', 'plugins'],
  ]),
});
type AdminDiagnostics = ReturnType<typeof adminDiagnostics>;

const adminAuditLog = (client: OpenpeepsClientInstance) => ({
  useAuditLogList: (query?: AuditLogListQuery) =>
    apiHook(client.admin.auditLog.list, { queryParams: query }),
  /**
   * Download the full log as JSON (same blob pattern as the analytics export).
   * Not an apiHook: it is a one-shot manual action, not a cacheable read.
   */
  auditLogExport: (query?: AuditLogListQuery) =>
    client.admin.auditLog.export({
      queryParameters: query as never,
    }),
});
type AdminAuditLog = ReturnType<typeof adminAuditLog>;

export type AdminHooks = AdminAccounts &
  AdminBackupsConfig &
  AdminDbInvites &
  AdminPeopleContent &
  AdminAnalytics &
  AdminAuditLog &
  AdminDiagnostics;

export const adminHooks = (client: OpenpeepsClientInstance): AdminHooks => ({
  ...adminAccounts(client),
  ...adminBackupsConfig(client),
  ...adminDbInvites(client),
  ...adminPeopleContent(client),
  ...adminAnalytics(client),
  ...adminAuditLog(client),
  ...adminDiagnostics(client),
});
