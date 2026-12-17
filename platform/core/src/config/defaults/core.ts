import {
  DEFAULT_MAX_MEDIA_UPLOAD_MB,
  type CoreConfig,
} from '@openpeepshq/common/types';
import db from './db';
import redis from './redis';
import { readEnvInteger, resolveJwtSecret } from '../helpers';
import logs from './logs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export const defaultConfig: CoreConfig = {
  version: process.env.VERSION || 'dev',
  environment: process.env.ENVIRONMENT || 'local',
  server: {
    host: process.env.SERVER_HOST || 'localhost:5174',
    signUpsOpen: true,
    publicContent: false,
    maxProfiles: readEnvInteger('SERVER_MAX_PROFILES', 0) || undefined,
  },
  db,
  redis,
  email: {
    service: 'smtp',
    defaultTemplatePath: 'assets/email/templates',
    defaultFrom: process.env.EMAIL_DEFAULT_FROM,
    transportConfig: {
      host: process.env.EMAIL_CONFIG_HOST || 'localhost',
      port: readEnvInteger('EMAIL_CONFIG_PORT', 465),
      secure: process.env.EMAIL_CONFIG_SECURE !== 'false',
      ...(process.env.EMAIL_CONFIG_AUTH_USER
        ? {
            auth: {
              user: process.env.EMAIL_CONFIG_AUTH_USER,
              pass: process.env.EMAIL_CONFIG_AUTH_PASS,
            },
          }
        : {}),
    },
  },
  logs,
  media: {
    maxUploadMb: DEFAULT_MAX_MEDIA_UPLOAD_MB,
    storage: {
      driver: 'openpeeps',
      params: {
        host: process.env.MEDIA_STORAGE_PARAMS_HOST,
        prefix: process.env.MEDIA_STORAGE_PARAMS_PREFIX || '/storage',
        path: process.env.MEDIA_STORAGE_PARAMS_PATH || './.media',
      },
    },
  },
  network: {
    port: readEnvInteger('NETWORK_PORT', 5173),
  },
  // Relative defaults resolve from `platform/server`, where dev and start run.
  plugins: {
    path: path.resolve(process.env.PLUGINS_PATH || '../../plugins'),
    rootPackageJsonPath: path.resolve(
      process.env.ROOT_PACKAGE_JSON_PATH || '../../package.json',
    ),
  },
  secrets: {
    jwt: resolveJwtSecret(),
  },
  jams: {
    livekit: {
      // Shared test SFU when unset; jams still need API key/secret to enable.
      url: process.env.JAMS_LIVEKIT_URL || 'https://livekit.test.allpeep.cloud',
      apiKey: process.env.JAMS_LIVEKIT_API_KEY,
      apiSecret: process.env.JAMS_LIVEKIT_API_SECRET,
      recordingEnabled: process.env.JAMS_LIVEKIT_RECORDING_ENABLED === 'true',
    },
  },
  vapid: {
    privateKey: process.env.VAPID_PRIVATE_KEY,
    publicKey: process.env.VAPID_PUBLIC_KEY,
  },
  federation: {
    active: false,
    allowedHosts: [],
    blockedHosts: [],
  },
  atproto: {
    active: false,
    allowedPdsHosts: [],
    handleDomain: process.env.ATPROTO_HANDLE_DOMAIN || 'localhost',
    ingestEnabled: false,
    oauthClients: [],
    maxBlobBytes: 20 * 1024 * 1024,
    allowedBlobMimeTypes: [
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'video/mp4',
      'application/pdf',
    ],
    handleDns: { enabled: false, provider: 'cloudflare' },
  },
  activityPub: {
    defaultDomain: process.env.ACTIVITY_PUB_DEFAULT_DOMAIN || 'localhost',
    itemsPerPage: readEnvInteger('ACTIVITY_PUB_ITEMS_PER_PAGE', 40),
    threadDepth: readEnvInteger('ACTIVITY_PUB_THRED_DEPTH', 10),
    federation: {
      requestTimeout: readEnvInteger(
        'ACTIVITY_PUB_FEDERATION_REQUEST_TIMEOUT',
        5000,
      ),
    },
  },
  sso: { generic: [], oidc: [] },
  oauth: { dynamicRegistration: false, clientSecretLifetimeSeconds: 31536000 },
  services: {
    sentry: {
      // Opt-in only — no shared default DSN (privacy for self-hosted deploys).
      enabled: Boolean(process.env.SENTRY_DSN),
      replayEnabled: Boolean(process.env.SENTRY_DSN),
      dsn: process.env.SENTRY_DSN || undefined,
    },
    location: {
      type: 'nominatim',
      url: 'https://nominatim.allpeep.cloud/',
      apiKey: process.env.NOMINATIM_API_KEY,
    },
  },
  apps: {
    ios: {
      teamId: process.env.APPS_IOS_TEAM_ID,
      bundleIdentifier: process.env.APPS_IOS_BUNDLE_IDENTIFIER,
      apnKeyId: process.env.APPS_IOS_APN_KEY_ID,
      apnSigningKey: process.env.APPS_IOS_APN_SIGNING_KEY,
    },
    android: {
      packageName: process.env.APPS_ANDROID_PACKAGE_NAME,
    },
  },
  payments: {
    stripe: {
      paidMembership: {
        enabled: false,
        productId: process.env.PAYMENTS_STRIPE_PRODUCT_ID,
        trialPeriodDays: readEnvInteger('PAYMENTS_STRIPE_TRIAL_PERIOD_DAYS', 0),
      },
      publishableKey: process.env.PAYMENTS_STRIPE_PUBLISHABLE_KEY,
      secretKey: process.env.PAYMENTS_STRIPE_SECRET_KEY,
      webhookSecret: process.env.PAYMENTS_STRIPE_WEBHOOK_SECRET,
    },
  },
};
