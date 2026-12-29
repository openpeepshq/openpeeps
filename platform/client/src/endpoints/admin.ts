import {
  AccessToken,
  AdminGroup,
  AdminProfileSummary,
  ReportResolution,
  ReportWithMeta,
  RoleData,
} from '@openpeepshq/common';

import {
  AdminServerStats,
  AnalyticsBackfillInput,
  AnalyticsBackfillResponse,
  AnalyticsClicks,
  AnalyticsDateQuery,
  AnalyticsEngagement,
  AnalyticsGrowth,
  AnalyticsOnboarding,
  AnalyticsOverview,
  AnalyticsReportSettings,
  AnalyticsRetention,
} from '@openpeepshq/common';

import { Role } from '@openpeepshq/common';

import {
  AccessTokenCreationData,
  AdminEmailQueueStats,
  AdminEmailQueueTestInput,
  AdminEmailTestInput,
  AdminJobDetail,
  AdminPerformanceStats,
  LivekitDiagnosis,
  ConfigData,
  ConfigDataWithDefaults,
  ExplorerRowsResponse,
  ExplorerSqlInput,
  ExplorerSqlResponse,
  ExplorerTablesResponse,
  ExplorerUpdateRowInput,
  ExplorerUpdateRowResponse,
  InviteLinkData,
  InviteLinkWithMeta,
  LogRow,
  OAuthClient,
  OAuthClientCreated,
  OAuthClientCreation,
  OAuthClientSecretRotated,
  ProfileWithMeta,
  PublicAccessToken,
  Resource,
  StoredMediaList,
  SuccessResponse,
  TokenResponse,
} from '@openpeepshq/common';

import { allpeepPayloadEndpoint } from './helpers';

import {
  AccountData,
  PublicAccount,
  AdminPluginInfo,
  PluginInstallSource,
  AuditLogEntry,
  AuditLogListQuery,
  AdminSubscriber,
  AdminRefundResult,
  PluginStoreCatalog,
} from '@openpeepshq/common';
import { FetchClient } from '@openpeepshq/fetch-client';
import { allpeepNoPayloadEndpoint } from './helpers';
import type {
  OpenpeepsNoPayloadEndpoint,
  OpenpeepsPayloadEndpoint,
} from '../types';

export type ExplorerRowsQuery = Record<string, string>;

type AdminI18nBundle = {
  defaults: Resource;
  merged: Resource;
  overrides: Resource;
};

type AnalyticsExport = {
  filename: string;
  contentType: string;
  content: string;
  encoding: 'utf8' | 'base64';
};

// Explicit return type keeps `tsc` from serializing the expanded endpoint
// graph into `.d.ts` (TS7056 otherwise once PublicPost grows).
export type Admin = {
  accounts: {
    list: OpenpeepsNoPayloadEndpoint<PublicAccount[]>;
    findById: OpenpeepsNoPayloadEndpoint<PublicAccount, { id: string }>;
    update: OpenpeepsPayloadEndpoint<
      PublicAccount,
      Partial<AccountData>,
      { id: string }
    >;
    delete: OpenpeepsNoPayloadEndpoint<PublicAccount, { id: string }>;
  };
  backups: {
    list: OpenpeepsNoPayloadEndpoint<string[]>;
    create: OpenpeepsNoPayloadEndpoint<SuccessResponse>;
    restore: OpenpeepsPayloadEndpoint<SuccessResponse, File>;
  };
  media: {
    list: OpenpeepsNoPayloadEndpoint<StoredMediaList>;
    delete: OpenpeepsNoPayloadEndpoint<SuccessResponse, { storageId: string }>;
  };
  config: {
    read: OpenpeepsNoPayloadEndpoint<
      ConfigDataWithDefaults,
      { namespace: string; name: string }
    >;
    update: OpenpeepsPayloadEndpoint<
      SuccessResponse,
      Partial<ConfigData>,
      { namespace: string; name: string }
    >;
  };
  configuration: {
    email: {
      sendTest: OpenpeepsPayloadEndpoint<SuccessResponse, AdminEmailTestInput>;
    };
  };
  diagnostics: {
    email: {
      queueStats: OpenpeepsNoPayloadEndpoint<AdminEmailQueueStats>;
      queueTest: OpenpeepsPayloadEndpoint<
        SuccessResponse,
        AdminEmailQueueTestInput
      >;
    };
    jobs: {
      jobDetail: OpenpeepsNoPayloadEndpoint<
        AdminJobDetail,
        { queue: string; jobId: string }
      >;
    };
    performance: OpenpeepsNoPayloadEndpoint<AdminPerformanceStats>;
    livekit: OpenpeepsNoPayloadEndpoint<LivekitDiagnosis>;
  };
  db: {
    token: OpenpeepsNoPayloadEndpoint<TokenResponse>;
    tables: OpenpeepsNoPayloadEndpoint<ExplorerTablesResponse>;
    rows: OpenpeepsNoPayloadEndpoint<
      ExplorerRowsResponse,
      { table: string },
      ExplorerRowsQuery
    >;
    updateRow: OpenpeepsPayloadEndpoint<
      ExplorerUpdateRowResponse,
      ExplorerUpdateRowInput,
      { table: string }
    >;
    exportCsv: (table: string, query?: ExplorerRowsQuery) => Promise<string>;
    runSql: OpenpeepsPayloadEndpoint<ExplorerSqlResponse, ExplorerSqlInput>;
  };
  i18n: {
    read: OpenpeepsNoPayloadEndpoint<AdminI18nBundle>;
    update: OpenpeepsPayloadEndpoint<SuccessResponse, Resource>;
  };
  invites: {
    create: OpenpeepsPayloadEndpoint<InviteLinkWithMeta, InviteLinkData>;
    list: OpenpeepsNoPayloadEndpoint<InviteLinkWithMeta[]>;
    update: OpenpeepsPayloadEndpoint<
      InviteLinkWithMeta,
      Partial<Pick<InviteLinkData, 'maxUses' | 'expiresAt'>>,
      { id: string }
    >;
    activate: OpenpeepsNoPayloadEndpoint<SuccessResponse, { id: string }>;
    deactivate: OpenpeepsNoPayloadEndpoint<SuccessResponse, { id: string }>;
  };
  logs: {
    list: OpenpeepsNoPayloadEndpoint<LogRow[], undefined, { date?: string }>;
  };
  posts: {
    pinGlobally: OpenpeepsPayloadEndpoint<SuccessResponse, { postId: string }>;
    announce: OpenpeepsNoPayloadEndpoint<SuccessResponse, { id: string }>;
  };
  profiles: {
    list: OpenpeepsNoPayloadEndpoint<ProfileWithMeta[]>;
    exportCsv: () => Promise<string>;
    listByAccount: OpenpeepsNoPayloadEndpoint<
      ProfileWithMeta[],
      { id: string }
    >;
    delete: OpenpeepsNoPayloadEndpoint<ProfileWithMeta, { id: string }>;
    listRoles: OpenpeepsNoPayloadEndpoint<Role[], { id: string }>;
    updateRoles: OpenpeepsPayloadEndpoint<
      Role[],
      { roles: Role[] },
      { id: string }
    >;
    activitySummary: OpenpeepsNoPayloadEndpoint<
      AdminProfileSummary,
      { id: string }
    >;
  };
  roles: {
    list: OpenpeepsNoPayloadEndpoint<Role[]>;
    create: OpenpeepsPayloadEndpoint<Role, Omit<RoleData, 'default'>>;
    update: OpenpeepsPayloadEndpoint<Role, RoleData, { roleId: string }>;
  };
  stats: {
    general: OpenpeepsNoPayloadEndpoint<AdminServerStats>;
  };
  analytics: {
    overview: OpenpeepsNoPayloadEndpoint<
      AnalyticsOverview,
      undefined,
      AnalyticsDateQuery
    >;
    growth: OpenpeepsNoPayloadEndpoint<
      AnalyticsGrowth,
      undefined,
      AnalyticsDateQuery
    >;
    engagement: OpenpeepsNoPayloadEndpoint<
      AnalyticsEngagement,
      undefined,
      AnalyticsDateQuery
    >;
    onboarding: OpenpeepsNoPayloadEndpoint<
      AnalyticsOnboarding,
      undefined,
      AnalyticsDateQuery
    >;
    retention: OpenpeepsNoPayloadEndpoint<
      AnalyticsRetention,
      undefined,
      AnalyticsDateQuery
    >;
    clicks: OpenpeepsNoPayloadEndpoint<
      AnalyticsClicks,
      undefined,
      AnalyticsDateQuery
    >;
    reportSettings: {
      read: OpenpeepsNoPayloadEndpoint<AnalyticsReportSettings>;
      update: OpenpeepsPayloadEndpoint<
        AnalyticsReportSettings,
        AnalyticsReportSettings
      >;
    };
    export: OpenpeepsNoPayloadEndpoint<
      AnalyticsExport,
      undefined,
      AnalyticsDateQuery & { format?: 'csv' | 'pdf' }
    >;
    backfill: OpenpeepsPayloadEndpoint<
      AnalyticsBackfillResponse,
      AnalyticsBackfillInput
    >;
  };
  auditLog: {
    list: OpenpeepsNoPayloadEndpoint<
      { entries: AuditLogEntry[] },
      undefined,
      AuditLogListQuery
    >;
    export: OpenpeepsNoPayloadEndpoint<
      AnalyticsExport,
      undefined,
      AuditLogListQuery
    >;
  };
  reports: {
    list: OpenpeepsNoPayloadEndpoint<ReportWithMeta[]>;
    findById: OpenpeepsNoPayloadEndpoint<ReportWithMeta, { reportId: string }>;
    resolve: OpenpeepsPayloadEndpoint<
      SuccessResponse,
      { resolution: ReportResolution },
      { reportId: string }
    >;
    reopen: OpenpeepsNoPayloadEndpoint<SuccessResponse, { reportId: string }>;
    reveal: OpenpeepsPayloadEndpoint<
      SuccessResponse,
      { contentType: 'post' | 'profile'; contentId?: string },
      { reportId: string }
    >;
  };
  groups: {
    list: OpenpeepsNoPayloadEndpoint<AdminGroup[]>;
    delete: OpenpeepsNoPayloadEndpoint<SuccessResponse, { groupId: string }>;
  };
  subscriptions: {
    list: OpenpeepsNoPayloadEndpoint<AdminSubscriber[]>;
    cancelAtPeriodEnd: OpenpeepsNoPayloadEndpoint<
      SuccessResponse,
      { customerId: string }
    >;
    cancelImmediately: OpenpeepsNoPayloadEndpoint<
      SuccessResponse,
      { customerId: string }
    >;
    refund: OpenpeepsNoPayloadEndpoint<
      AdminRefundResult,
      { customerId: string }
    >;
  };
  serviceAccessTokens: {
    list: OpenpeepsNoPayloadEndpoint<PublicAccessToken[]>;
    create: OpenpeepsPayloadEndpoint<AccessToken, AccessTokenCreationData>;
    revoke: OpenpeepsNoPayloadEndpoint<
      SuccessResponse,
      { accessTokenId: string }
    >;
  };
  oauthClients: {
    list: OpenpeepsNoPayloadEndpoint<OAuthClient[]>;
    create: OpenpeepsPayloadEndpoint<OAuthClientCreated, OAuthClientCreation>;
    rotateSecret: OpenpeepsNoPayloadEndpoint<
      OAuthClientSecretRotated,
      { clientId: string }
    >;
    delete: OpenpeepsNoPayloadEndpoint<SuccessResponse, { clientId: string }>;
  };
  plugins: {
    list: OpenpeepsNoPayloadEndpoint<AdminPluginInfo[]>;
    store: OpenpeepsNoPayloadEndpoint<PluginStoreCatalog>;
    install: OpenpeepsPayloadEndpoint<
      SuccessResponse & { pluginKey?: string },
      PluginInstallSource
    >;
    uninstall: OpenpeepsNoPayloadEndpoint<
      SuccessResponse,
      { namespace: string; name: string }
    >;
    update: OpenpeepsPayloadEndpoint<
      SuccessResponse,
      { enabled: boolean },
      { namespace: string; name: string }
    >;
    reload: OpenpeepsNoPayloadEndpoint<SuccessResponse>;
  };
};

export const admin = (rawClient: FetchClient): Admin => ({
  accounts: {
    list: allpeepNoPayloadEndpoint<PublicAccount[]>(
      rawClient,
      '/admin/accounts',
    ),
    findById: allpeepNoPayloadEndpoint<PublicAccount, { id: string }>(
      rawClient,
      '/admin/accounts/:id',
    ),
    update: allpeepPayloadEndpoint<
      PublicAccount,
      Partial<AccountData>,
      { id: string }
    >(rawClient, '/admin/accounts/:id', 'patch'),
    delete: allpeepNoPayloadEndpoint<PublicAccount, { id: string }>(
      rawClient,
      '/admin/accounts/:id',
      'delete',
    ),
  },
  backups: {
    list: allpeepNoPayloadEndpoint<string[]>(rawClient, '/admin/backups'),
    create: allpeepNoPayloadEndpoint<SuccessResponse>(
      rawClient,
      '/admin/backups',
      'post',
    ),
    restore: allpeepPayloadEndpoint<SuccessResponse, File>(
      rawClient,
      '/admin/backups/restore',
      'post',
    ),
  },
  media: {
    list: allpeepNoPayloadEndpoint<StoredMediaList>(rawClient, '/admin/media'),
    delete: allpeepNoPayloadEndpoint<SuccessResponse, { storageId: string }>(
      rawClient,
      '/admin/media/:storageId',
      'delete',
    ),
  },
  config: {
    read: allpeepNoPayloadEndpoint<
      ConfigDataWithDefaults,
      { namespace: string; name: string }
    >(rawClient, '/admin/config/:namespace/:name'),
    update: allpeepPayloadEndpoint<
      SuccessResponse,
      Partial<ConfigData>,
      { namespace: string; name: string }
    >(rawClient, '/admin/config/:namespace/:name', 'patch'),
  },
  configuration: {
    email: {
      sendTest: allpeepPayloadEndpoint<SuccessResponse, AdminEmailTestInput>(
        rawClient,
        '/admin/configuration/email/test',
        'post',
      ),
    },
  },
  diagnostics: {
    email: {
      queueStats: allpeepNoPayloadEndpoint<AdminEmailQueueStats>(
        rawClient,
        '/admin/diagnostics/email/queue-stats',
      ),
      queueTest: allpeepPayloadEndpoint<
        SuccessResponse,
        AdminEmailQueueTestInput
      >(rawClient, '/admin/diagnostics/email/test', 'post'),
    },
    jobs: {
      jobDetail: allpeepNoPayloadEndpoint<
        AdminJobDetail,
        { queue: string; jobId: string }
      >(rawClient, '/admin/diagnostics/jobs/:queue/:jobId'),
    },
    performance: allpeepNoPayloadEndpoint<AdminPerformanceStats>(
      rawClient,
      '/admin/diagnostics/performance',
    ),
    livekit: allpeepNoPayloadEndpoint<LivekitDiagnosis>(
      rawClient,
      '/admin/diagnostics/livekit',
    ),
  },
  db: {
    token: allpeepNoPayloadEndpoint<TokenResponse>(
      rawClient,
      '/admin/db/token',
    ),
    tables: allpeepNoPayloadEndpoint<ExplorerTablesResponse>(
      rawClient,
      '/admin/db/tables',
    ),
    rows: allpeepNoPayloadEndpoint<
      ExplorerRowsResponse,
      { table: string },
      ExplorerRowsQuery
    >(rawClient, '/admin/db/tables/:table/rows'),
    updateRow: allpeepPayloadEndpoint<
      ExplorerUpdateRowResponse,
      ExplorerUpdateRowInput,
      { table: string }
    >(rawClient, '/admin/db/tables/:table/rows', 'put'),
    exportCsv: async (table: string, query?: ExplorerRowsQuery) => {
      const params = new URLSearchParams();
      if (query) {
        for (const [key, value] of Object.entries(query)) {
          if (value != null && value !== '') {
            params.set(key, String(value));
          }
        }
      }
      const qs = params.toString();
      const path = `/admin/db/tables/${encodeURIComponent(table)}/export${qs ? `?${qs}` : ''}`;
      const response = await rawClient.get(path);
      if (!response.ok) {
        throw { ...(await response.json()), status: response.status };
      }
      return response.text();
    },
    runSql: allpeepPayloadEndpoint<ExplorerSqlResponse, ExplorerSqlInput>(
      rawClient,
      '/admin/db/sql',
      'post',
    ),
  },
  i18n: {
    read: allpeepNoPayloadEndpoint<{
      defaults: Resource;
      merged: Resource;
      overrides: Resource;
    }>(rawClient, '/admin/i18n'),
    update: allpeepPayloadEndpoint<SuccessResponse, Resource>(
      rawClient,
      '/admin/i18n/overrides',
      'put',
    ),
  },
  invites: {
    create: allpeepPayloadEndpoint<InviteLinkWithMeta, InviteLinkData>(
      rawClient,
      '/invite-links',
    ),
    list: allpeepNoPayloadEndpoint<InviteLinkWithMeta[]>(
      rawClient,
      '/invite-links',
    ),
    update: allpeepPayloadEndpoint<
      InviteLinkWithMeta,
      Partial<Pick<InviteLinkData, 'maxUses' | 'expiresAt'>>,
      { id: string }
    >(rawClient, '/invite-links/:id', 'patch'),
    activate: allpeepNoPayloadEndpoint<SuccessResponse, { id: string }>(
      rawClient,
      '/invite-links/:id/activate',
      'put',
    ),
    deactivate: allpeepNoPayloadEndpoint<SuccessResponse, { id: string }>(
      rawClient,
      '/invite-links/:id/deactivate',
      'put',
    ),
  },
  logs: {
    list: allpeepNoPayloadEndpoint<LogRow[], undefined, { date?: string }>(
      rawClient,
      '/admin/logs',
    ),
  },
  posts: {
    pinGlobally: allpeepPayloadEndpoint<SuccessResponse, { postId: string }>(
      rawClient,
      '/admin/pinned-post',
      'patch',
    ),
    announce: allpeepNoPayloadEndpoint<SuccessResponse, { id: string }>(
      rawClient,
      '/admin/posts/:id/announce',
      'post',
    ),
  },
  profiles: {
    list: allpeepNoPayloadEndpoint<ProfileWithMeta[]>(
      rawClient,
      '/admin/profiles',
    ),
    exportCsv: async () => {
      const response = await rawClient.get('/admin/profiles/export');

      if (!response.ok) {
        throw { ...(await response.json()), status: response.status };
      }

      return response.text();
    },
    listByAccount: allpeepNoPayloadEndpoint<ProfileWithMeta[], { id: string }>(
      rawClient,
      '/admin/profiles/by-account/:id',
    ),
    delete: allpeepNoPayloadEndpoint<ProfileWithMeta, { id: string }>(
      rawClient,
      '/admin/profiles/:id',
      'delete',
    ),
    listRoles: allpeepNoPayloadEndpoint<Role[], { id: string }>(
      rawClient,
      '/admin/profiles/:id/roles',
    ),
    updateRoles: allpeepPayloadEndpoint<
      Role[],
      { roles: Role[] },
      { id: string }
    >(rawClient, '/admin/profiles/:id/roles', 'put'),
    activitySummary: allpeepNoPayloadEndpoint<
      AdminProfileSummary,
      { id: string }
    >(rawClient, '/admin/profiles/:id/activity-summary'),
  },
  roles: {
    list: allpeepNoPayloadEndpoint<Role[]>(rawClient, '/admin/roles'),
    create: allpeepPayloadEndpoint<Role, Omit<RoleData, 'default'>>(
      rawClient,
      '/admin/roles',
      'post',
    ),
    update: allpeepPayloadEndpoint<Role, RoleData, { roleId: string }>(
      rawClient,
      '/admin/roles/:roleId',
      'put',
    ),
  },
  stats: {
    general: allpeepNoPayloadEndpoint<AdminServerStats>(
      rawClient,
      '/admin/stats',
    ),
  },
  analytics: {
    overview: allpeepNoPayloadEndpoint<
      AnalyticsOverview,
      undefined,
      AnalyticsDateQuery
    >(rawClient, '/admin/analytics/overview'),
    growth: allpeepNoPayloadEndpoint<
      AnalyticsGrowth,
      undefined,
      AnalyticsDateQuery
    >(rawClient, '/admin/analytics/growth'),
    engagement: allpeepNoPayloadEndpoint<
      AnalyticsEngagement,
      undefined,
      AnalyticsDateQuery
    >(rawClient, '/admin/analytics/engagement'),
    onboarding: allpeepNoPayloadEndpoint<
      AnalyticsOnboarding,
      undefined,
      AnalyticsDateQuery
    >(rawClient, '/admin/analytics/onboarding'),
    retention: allpeepNoPayloadEndpoint<
      AnalyticsRetention,
      undefined,
      AnalyticsDateQuery
    >(rawClient, '/admin/analytics/retention'),
    clicks: allpeepNoPayloadEndpoint<
      AnalyticsClicks,
      undefined,
      AnalyticsDateQuery
    >(rawClient, '/admin/analytics/clicks'),
    reportSettings: {
      read: allpeepNoPayloadEndpoint<AnalyticsReportSettings>(
        rawClient,
        '/admin/analytics/report-settings',
      ),
      update: allpeepPayloadEndpoint<
        AnalyticsReportSettings,
        AnalyticsReportSettings
      >(rawClient, '/admin/analytics/report-settings', 'put'),
    },
    export: allpeepNoPayloadEndpoint<
      {
        filename: string;
        contentType: string;
        content: string;
        encoding: 'utf8' | 'base64';
      },
      undefined,
      AnalyticsDateQuery & { format?: 'csv' | 'pdf' }
    >(rawClient, '/admin/analytics/export'),
    backfill: allpeepPayloadEndpoint<
      AnalyticsBackfillResponse,
      AnalyticsBackfillInput
    >(rawClient, '/admin/analytics/backfill', 'post'),
  },
  auditLog: {
    list: allpeepNoPayloadEndpoint<
      { entries: AuditLogEntry[] },
      undefined,
      AuditLogListQuery
    >(rawClient, '/admin/audit-log'),
    export: allpeepNoPayloadEndpoint<
      AnalyticsExport,
      undefined,
      AuditLogListQuery
    >(rawClient, '/admin/audit-log/export'),
  },
  reports: {
    list: allpeepNoPayloadEndpoint<ReportWithMeta[]>(
      rawClient,
      '/admin/reports',
    ),
    findById: allpeepNoPayloadEndpoint<ReportWithMeta, { reportId: string }>(
      rawClient,
      '/admin/reports/:reportId',
    ),
    resolve: allpeepPayloadEndpoint<
      SuccessResponse,
      { resolution: ReportResolution },
      { reportId: string }
    >(rawClient, '/admin/reports/:reportId/resolve', 'put'),
    reopen: allpeepNoPayloadEndpoint<SuccessResponse, { reportId: string }>(
      rawClient,
      '/admin/reports/:reportId/reopen',
      'put',
    ),
    reveal: allpeepPayloadEndpoint<
      SuccessResponse,
      { contentType: 'post' | 'profile'; contentId?: string },
      { reportId: string }
    >(rawClient, '/admin/reports/:reportId/reveal'),
  },
  groups: {
    list: allpeepNoPayloadEndpoint<AdminGroup[]>(rawClient, '/admin/groups'),
    delete: allpeepNoPayloadEndpoint<SuccessResponse, { groupId: string }>(
      rawClient,
      '/admin/groups/:groupId',
      'delete',
    ),
  },
  subscriptions: {
    list: allpeepNoPayloadEndpoint<AdminSubscriber[]>(
      rawClient,
      '/admin/subscriptions',
    ),
    cancelAtPeriodEnd: allpeepNoPayloadEndpoint<
      SuccessResponse,
      { customerId: string }
    >(rawClient, '/admin/subscriptions/:customerId/cancel', 'post'),
    cancelImmediately: allpeepNoPayloadEndpoint<
      SuccessResponse,
      { customerId: string }
    >(rawClient, '/admin/subscriptions/:customerId/cancel-immediately', 'post'),
    refund: allpeepNoPayloadEndpoint<AdminRefundResult, { customerId: string }>(
      rawClient,
      '/admin/subscriptions/:customerId/refund',
      'post',
    ),
  },
  serviceAccessTokens: {
    list: allpeepNoPayloadEndpoint<PublicAccessToken[]>(
      rawClient,
      '/admin/service-access-tokens',
    ),
    create: allpeepPayloadEndpoint<AccessToken, AccessTokenCreationData>(
      rawClient,
      '/admin/service-access-tokens',
      'post',
    ),
    revoke: allpeepNoPayloadEndpoint<
      SuccessResponse,
      { accessTokenId: string }
    >(rawClient, '/admin/service-access-tokens/:accessTokenId', 'delete'),
  },
  oauthClients: {
    list: allpeepNoPayloadEndpoint<OAuthClient[]>(
      rawClient,
      '/admin/oauth/clients',
    ),
    create: allpeepPayloadEndpoint<OAuthClientCreated, OAuthClientCreation>(
      rawClient,
      '/admin/oauth/clients',
    ),
    rotateSecret: allpeepNoPayloadEndpoint<
      OAuthClientSecretRotated,
      { clientId: string }
    >(rawClient, '/admin/oauth/clients/:clientId', 'put'),
    delete: allpeepNoPayloadEndpoint<SuccessResponse, { clientId: string }>(
      rawClient,
      '/admin/oauth/clients/:clientId',
      'delete',
    ),
  },
  plugins: {
    list: allpeepNoPayloadEndpoint<AdminPluginInfo[]>(
      rawClient,
      '/admin/plugins',
    ),
    store: allpeepNoPayloadEndpoint<PluginStoreCatalog>(
      rawClient,
      '/admin/plugins/store',
    ),
    install: allpeepPayloadEndpoint<
      SuccessResponse & { pluginKey?: string },
      PluginInstallSource
    >(rawClient, '/admin/plugins/install', 'post'),
    uninstall: allpeepNoPayloadEndpoint<
      SuccessResponse,
      { namespace: string; name: string }
    >(rawClient, '/admin/plugins/:namespace/:name', 'delete'),
    update: allpeepPayloadEndpoint<
      SuccessResponse,
      { enabled: boolean },
      { namespace: string; name: string }
    >(rawClient, '/admin/plugins/:namespace/:name', 'patch'),
    reload: allpeepNoPayloadEndpoint<SuccessResponse>(
      rawClient,
      '/admin/plugins/reload',
      'post',
    ),
  },
});
