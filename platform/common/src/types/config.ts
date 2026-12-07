import type { ReadableStream } from 'node:stream/web';
import { z, ZodString, type ZodType } from 'zod';
import {
  accessTokenCapabilities,
  accessTokenRelationships,
  profileCapabilities,
  profileRelationships,
  reportCapabilities,
  reportRelationships,
} from './capabilities';
import { postCapabilities } from './capabilities';
import { postRelationships } from './capabilities';
import { additionalForbiddenHandlesSchema } from './forbiddenHandles';

export const passwordPlaceHolder = '*********';

/**
 * A post-reaction value: a non-empty emoji (or emoji sequence) string.
 * Communities allow arbitrary emojis via `content.allowedReactions`, so this
 * is a validated string rather than the curated enum. The schema lives here
 * (not in `models.ts`) because `models.ts` already imports from this file,
 * which keeps the dependency one-directional; the curated default set
 * (`REACTION_TYPES`) and the `resolveAllowedReactions` helper live in
 * `models.ts`, which re-exports nothing from the schema.
 */
export const reactionEmojiSchema = z.string().trim().min(1).max(32);

export const password = (sanitize?: boolean) =>
  sanitize
    ? z
        .string()
        .transform(() => passwordPlaceHolder)
        .describe('password')
    : z.string();

export const fixed = <T extends ZodType>(type: T, sanitize?: boolean): T =>
  (sanitize ? type.describe('fixed') : type) as T;

export const hidden = <T extends ZodType>(type: T): T =>
  type.describe('hidden') as T;

export const longText = (type: ZodString) => type.describe('longText');

export const mediaStorageParamsSchema = z.object({
  path: z.string(),
  prefix: z.string(),
  host: z.string().optional(),
});
export type MediaStorageParams = z.infer<typeof mediaStorageParamsSchema>;

/** MiB. 1024 is 1 GiB — the default shown in the admin media section. */
export const DEFAULT_MAX_MEDIA_UPLOAD_MB = 1024;

export const mediaUploadLimitBytes = (maxUploadMb: number) => {
  const mb =
    Number.isInteger(maxUploadMb) && maxUploadMb >= 1
      ? maxUploadMb
      : DEFAULT_MAX_MEDIA_UPLOAD_MB;
  return mb * 1024 * 1024;
};

export const stripePaymentConfigSchema = (sanitize?: boolean) =>
  z.object({
    paidMembership: z
      .object({
        enabled: z.boolean(),
        productId: z.string().optional(),
        trialPeriodDays: z.number().optional(),
      })
      .optional(),
    publishableKey: password(sanitize).optional(),
    secretKey: password(sanitize).optional(),
    webhookSecret: password(sanitize).optional(),
  });
export type StripePaymentConfig = z.infer<
  ReturnType<typeof stripePaymentConfigSchema>
>;

export const emailConfigSchemaFactory = (sanitize?: boolean) =>
  z.object({
    service: z.string(),
    defaultTemplatePath: z.string(),
    defaultFrom: z.string().optional(),
    transportConfig: z.object({
      host: z.string(),
      port: z.number(),
      secure: z.boolean().default(true),
      // Optional so unauthenticated SMTP (e.g. Mailpit) can omit credentials.
      auth: z
        .object({
          user: z.string().optional(),
          pass: password(sanitize).optional(),
        })
        .optional(),
    }),
  });

export const emailConfigSchema = emailConfigSchemaFactory(false);
export const emailConfigSanitizedSchema = emailConfigSchemaFactory(true);
export type EmailConfig = z.infer<typeof emailConfigSchema>;

export type ConfigValue = string | number | boolean | undefined;
export interface ConfigTree {
  [key: string]:
    | ConfigTree
    | ConfigValue
    | (ConfigTree | undefined)[]
    | (ConfigValue | undefined)[];
}
export type ConfigElement =
  | ConfigTree
  | ConfigValue
  | (ConfigTree | undefined)[]
  | (ConfigValue | undefined)[];
export type ConfigSchemaFactory<T> = (sanitize?: boolean) => ZodType<T>;

export interface ConfigSchema<T> {
  factory: ConfigSchemaFactory<T>;
  defaults: T;
}

export const coreConfigSchemaFactory = (sanitize?: boolean) =>
  z.object({
    version: fixed(z.string(), sanitize),
    environment: fixed(z.string(), sanitize),
    server: z.object({
      host: z.string(),
      signUpsOpen: z.boolean(),
      publicContent: z.boolean(),
      /** Cap on non-deleted profiles; 0 / unset = unlimited. Env-only (not admin-editable). */
      maxProfiles: fixed(z.number().int().nonnegative().optional(), sanitize),
    }),
    db: fixed(
      z.object({
        // Optional legacy fields so older stored configs still parse.
        url: z.string().url().optional(),
        databaseName: z.string().optional(),
        databaseUrl: z.string(),
      }),
      sanitize,
    ),
    redis: fixed(
      z.object({
        host: z.string(),
      }),
      sanitize,
    ),
    email: emailConfigSchemaFactory(sanitize).describe('hidden'),
    logs: z.object({
      local: fixed(
        z.object({
          path: z.string(),
        }),
        sanitize,
      ),
      retention: z.object({
        /** Age in days at which a daily log file is zipped. */
        zipAfterDays: z.number().int().min(1).default(7).catch(7),
        /** Age in days at which log files (and their zips) are deleted. */
        deleteAfterDays: z.number().int().min(1).default(30).catch(30),
      }),
    }),
    media: z.object({
      maxUploadMb: z
        .number()
        .int()
        .min(1)
        .default(DEFAULT_MAX_MEDIA_UPLOAD_MB)
        .catch(DEFAULT_MAX_MEDIA_UPLOAD_MB),
      storage: z.object({
        driver: z.enum(['openpeeps']),
        params: mediaStorageParamsSchema,
      }),
    }),
    network: z.object({
      port: z.number(),
    }),
    plugins: z.object({
      path: z.string(),
      rootPackageJsonPath: z.string(),
    }),
    secrets: z.object({
      jwt: password(sanitize),
    }),
    jams: z.object({
      livekit: z.object({
        url: z.string(),
        apiKey: z.string().optional(),
        apiSecret: password(sanitize).optional(),
        recordingEnabled: z.boolean().optional(),
      }),
    }),
    vapid: z.object({
      privateKey: password(sanitize).optional(),
      publicKey: z.string().optional(),
    }),
    federation: z.object({
      active: z.boolean(),
      /** Host patterns (`mastodon.social`, `*.example.com`). Empty = fail closed. */
      allowedHosts: z.array(z.string()).default([]),
      /** Blocked host patterns, same semantics as `allowedHosts`. Deny wins. */
      blockedHosts: z.array(z.string()).default([]),
    }),
    atproto: z
      .object({
        active: z.boolean().default(false),
        /** PDS host patterns. Empty = fail closed. */
        allowedPdsHosts: z.array(z.string()).default([]),
        handleDomain: z.string().default('localhost'),
        plcDirectory: z.string().optional(),
        ingestEnabled: z.boolean().default(false),
        relayUrl: z.string().optional(),
        /**
         * Dedicated AT JWT keys. The active key signs all tokens (its `kid`
         * appears in the JOSE header); previous keys stay verifiable until
         * their 90-day refresh tokens expire, so an overlap of at least
         * `ATPROTO_REFRESH_EXP` must be kept. When unset, the key is derived
         * from `secrets.jwt` (legacy path) and rotates with the community
         * JWT. Known limitation of that legacy path: no `kid` is issued, so
         * legacy tokens verify against whatever key is active *at verify
         * time* — rotating `secrets.jwt` (or first configuring `jwtKeys`)
         * invalidates outstanding legacy tokens immediately, with no
         * overlap window. Migrating to `jwtKeys` removes the coupling and
         * restores rotation overlap.
         */
        jwtKeys: z
          .object({
            active: z.object({
              kid: z.string(),
              /** 64-char base64url Ed25519 seed (tweetnacl `sign.keyPair.fromSeed`). */
              privateKey: z.string(),
            }),
            previous: z
              .array(
                z.object({
                  kid: z.string(),
                  /** 32-byte base64url Ed25519 public key. */
                  publicKey: z.string(),
                }),
              )
              .default([]),
          })
          .optional(),
        /**
         * OAuth clients for `/oauth/authorize`. A `redirect_uri` must exactly
         * match one of the client's registered URIs before the login form
         * renders — anything else is an open redirect with a code attached.
         * At least one URI is required: a client with an empty list can
         * never be redirected to, so registering one is a config error.
         */
        oauthClients: z
          .array(
            z.object({
              clientId: z.string(),
              redirectUris: z.array(z.string()).min(1),
            }),
          )
          .default([]),
        /** Max `uploadBlob` size in bytes (default 20 MiB). */
        maxBlobBytes: z
          .number()
          .int()
          .positive()
          .default(20 * 1024 * 1024),
        /** Mime types allowed through `uploadBlob`. */
        allowedBlobMimeTypes: z
          .array(z.string())
          .default([
            'image/png',
            'image/jpeg',
            'image/webp',
            'image/gif',
            'video/mp4',
            'application/pdf',
          ]),
        handleDns: z
          .object({
            enabled: z.boolean().default(false),
            provider: z
              .enum(['cloudflare', 'hetzner', 'digitalocean'])
              .default('cloudflare'),
            apiToken: password(sanitize).optional(),
          })
          .default({ enabled: false, provider: 'cloudflare' }),
      })
      .default({
        active: false,
        allowedPdsHosts: [],
        handleDomain: 'localhost',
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
      }),
    activityPub: z.object({
      defaultDomain: z.string(),
      itemsPerPage: z.number(),
      threadDepth: z.number(),
      federation: z.object({
        requestTimeout: z.number(),
      }),
    }),
    sso: z
      .object({
        onlySSO: z.boolean().optional(),
        generic: z
          .object({
            id: z.string().default('example-generic'),
            name: z.string().default('Generic SSO'),
            /** URL or path shown on the login page to start this provider's flow. */
            loginLink: z.string().optional(),
            userProfileRequest: z.object({
              url: z.string(),
              authHeader: z.string().optional(),
            }),
            userProfilePaths: z.object({
              email: z.string(),
              handle: z.string().optional(),
              avatar: z.string().optional(),
              displayName: z.string().optional(),
            }),
            createAccounts: z.boolean().optional(),
            createProfiles: z.boolean().optional(),
          })
          .default({
            id: 'example-generic',
            name: 'Generic SSO',
            loginLink: '',
            userProfileRequest: {
              url: 'https://example.com/profile',
              authHeader: 'Bearer ${token}',
            },
            userProfilePaths: {
              email: '$.data.account.email',
            },
            createAccounts: true,
            createProfiles: true,
          })
          .array(),
        oidc: z
          .object({
            id: z.string(),
            name: z.string(),
            kind: z
              .enum([
                'oidc',
                'github',
                'gitlab',
                'gitlab-selfhosted',
                'google',
                'entra',
                'auth0',
                'keycloak',
                'authentik',
                'okta',
                'discord',
                'pocketid',
              ])
              .optional(),
            instanceUrl: z.string().optional(),
            tenant: z.string().optional(),
            authorizationUrl: z.string(),
            tokenUrl: z.string(),
            userinfoUrl: z.string(),
            emailsUrl: z.string().optional(),
            jwksUri: z.string().optional(),
            endSessionUrl: z.string().optional(),
            clientId: z.string(),
            clientSecret: password(sanitize).optional(),
            scope: z.string().optional(),
            claimMapping: z
              .object({
                email: z.string().optional(),
                handle: z.string().optional(),
                displayName: z.string().optional(),
                avatar: z.string().optional(),
              })
              .optional(),
            approvalRequired: z.boolean().optional(),
          })
          .default({
            id: 'example-oidc',
            name: 'OIDC Provider',
            kind: 'oidc',
            authorizationUrl: 'https://example.com/authorize',
            tokenUrl: 'https://example.com/token',
            userinfoUrl: 'https://example.com/userinfo',
            clientId: '',
            scope: 'openid email profile',
            claimMapping: {
              email: 'email',
              handle: 'preferred_username',
              displayName: 'name',
              avatar: 'picture',
            },
            approvalRequired: false,
          })
          .array(),
      })
      .describe('hidden'),
    oauth: z
      .object({
        /** Allow anonymous RFC 7591 client registration at `/oauth/register`. */
        dynamicRegistration: z.boolean().default(false),
        /**
         * Lifetime of dynamically registered client secrets, in seconds;
         * `0` keeps the secret non-expiring. `client_secret_expires_at` in the
         * RFC 7591 response is derived from it, and `authenticateOAuthClient`
         * rejects an expired secret.
         */
        clientSecretLifetimeSeconds: z
          .number()
          .int()
          .nonnegative()
          .default(365 * 24 * 60 * 60),
      })
      .default({
        dynamicRegistration: false,
        clientSecretLifetimeSeconds: 365 * 24 * 60 * 60,
      }),
    services: z.object({
      sentry: z.object({
        enabled: z.boolean(),
        dsn: z.string().optional(),
        replayEnabled: z.boolean().optional(),
      }),
      location: z.object({
        type: z.string(),
        url: z.string(),
        apiKey: password(sanitize).optional(),
      }),
    }),
    apps: z.object({
      ios: z.object({
        url: z.string().optional(),
        bundleIdentifier: z.string().optional(),
        teamId: z.string().optional(),
        appId: z.string().optional(),
        apnKeyId: z.string().optional(),
        apnSigningKey: longText(z.string()).optional(),
      }),
      android: z.object({
        url: z.string().optional(),
        packageName: z.string().optional(),
        appId: z.string().optional(),
        fcmCredentials: longText(z.string()).optional(),
      }),
    }),
    payments: z.object({
      stripe: stripePaymentConfigSchema(sanitize),
    }),
  });

export const coreConfigSchema = coreConfigSchemaFactory(false);
export const coreConfigSanitizedSchema = coreConfigSchemaFactory(true);
export type CoreConfig = z.infer<typeof coreConfigSchema>;

/** Community-configured member profile fields (`profiles.additionalFields`). */
export const communityProfileAdditionalFieldSchema = z.object({
  // Trim so whitespace-only keys fail the same as "".
  key: z.string().trim().min(1),
  label: z.string(),
  icon: z.string().optional(),
  linkPattern: z.string().optional(),
});
export type CommunityProfileAdditionalField = z.infer<
  typeof communityProfileAdditionalFieldSchema
>;

export const communityConfigSchemaFactory = (_sanitize?: boolean) =>
  z.object({
    theme: z.object({
      base: z.string(),
      icon: z.string().optional(),
      mobileIcon: z.string().optional(),
      // Kept so /server/info still satisfies common 0.1.44 (required
      // theme.primaryHex) and RN 0.3.1 root-theme reads.
      primaryHex: z.string().optional(),
      logoFull: z.string().optional(),
      logoSmall: z.string().optional(),
      defaultProfileAvatar: z.string().optional(),
      defaultGroupAvatar: z.string().optional(),
      backgroundAuth: z.string().optional(),
      background: z.string().optional(),
      light: z.object({
        primaryHex: z.string(),
        secondaryHex: z.string().optional(),
        fontFamily: z.string().optional(),
        buttonRadius: z.string().optional(),
        radius: z.string().optional(),
        logoSmall: z.string().optional(),
        defaultProfileAvatar: z.string().optional(),
        defaultGroupAvatar: z.string().optional(),
        backgroundAuth: z.string().optional(),
        background: z.string().optional(),
      }),
      dark: z.object({
        primaryHex: z.string(),
        secondaryHex: z.string().optional(),
        fontFamily: z.string().optional(),
        buttonRadius: z.string().optional(),
        radius: z.string().optional(),
        logoSmall: z.string().optional(),
        defaultProfileAvatar: z.string().optional(),
        defaultGroupAvatar: z.string().optional(),
        backgroundAuth: z.string().optional(),
        background: z.string().optional(),
      }),
    }),
    profiles: z
      .object({
        additionalFields: z
          .array(communityProfileAdditionalFieldSchema)
          .optional(),
      })
      .optional(),
    info: z.object({
      name: z.string(),
      tagLine: z.string(),
      contactEmail: z.string().email().optional(),
      privacyPolicy: z.string().optional(),
      termsAndConditions: z.string().optional(),
      /** External bug report form; a "Report a bug" link is shown when set.
       *  `''` is the cleared value — pruneEmptyConfigStrings drops it on save.
       *  Only http(s) URLs are accepted; the render side re-checks as well. */
      bugReportUrl: z
        .union([z.literal(''), z.url({ protocol: /^https?$/ })])
        .optional(),
    }),
    content: z.object({
      aboutPage: z.string().optional(),
      welcomePage: z.string().optional(),
      codeOfConduct: z.string().optional(),
      welcomeEmail: z.string().optional(),
      pinnedPost: z.string().optional(),
      /** Local handles new members are made to follow on registration.
       *  Admin-managed via Community → Auto-follow accounts; only resolvable
       *  local profiles may be designated (federated handles are rejected). */
      autoFollow: z.string().array().optional(),
      /**
       * Emojis members can attach to posts. Absent (or empty, the "reset"
       * value) keeps the curated default set (REACTION_TYPES). Enforced at
       * the write path; reactions attached before a set change stay visible
       * (orphans).
       */
      allowedReactions: z.array(reactionEmojiSchema).max(64).optional(),
    }),
    settings: z.object({
      openRegistrations: z.boolean(),
      defaultLanguage: z.string().optional(),
      defaultTimeZone: z.string().optional(),
      defaultFeedFormat: z.enum(['threaded', 'linear']).optional(),
      /** Adds member profile pages to the sitemap. Off by default: a crawled
       *  profile is cached by search engines long after the member leaves. */
      indexProfiles: z.boolean().optional(),
      /**
       * Usernames this community blocks in addition to the built-in list.
       * Built-in names are not stored here and cannot be removed.
       */
      additionalForbiddenHandles: additionalForbiddenHandlesSchema.optional(),
    }),
    roles: z.object({
      onRegistration: z.object({
        add: z.string().array(),
        remove: z.string().array(),
      }),
      onEmailValidation: z.object({
        add: z.string().array(),
        remove: z.string().array(),
      }),
    }),
  });
export const communityConfigSchema = communityConfigSchemaFactory(false);
export const communityConfigSanitizedSchema =
  communityConfigSchemaFactory(true);
export type CommunityConfig = z.infer<typeof communityConfigSchema>;

const addWildCardOptions = (
  capabilities: [string, ...string[]],
): [string, ...string[]] => {
  const wildCard = '*';
  const firstLevelCategories = new Set(
    capabilities.map((capability) => capability.split('-')[0]),
  );
  const secondLevelCategories = [...firstLevelCategories].map(
    (flc) =>
      new Set(
        capabilities
          .map((c) => c.split('-'))
          .filter((clist) => clist[0] === flc)
          .map((clist) => `${flc}-${clist[1]}`),
      ),
  );
  return [
    wildCard,
    ...capabilities,
    [...firstLevelCategories].map((flc) => `${flc}-${wildCard}`),
    [...secondLevelCategories].flatMap((slc) => [
      ...slc,
      ...[...slc].map((key) => `${key}-${wildCard}`),
    ]),
  ].flat() as [string, ...string[]];
};

export const capabilitiesSchema = z
  .object({
    add: z.string().array().optional(),
    remove: z.string().array().optional(),
  })
  .optional();
export type Capabilities = z.infer<typeof capabilitiesSchema>;

const capabilitiesGroupSchema = <C extends string>(capabilities: [C, ...C[]]) =>
  z
    .object({
      add: z
        .array(z.enum(addWildCardOptions(capabilities)))
        .optional()
        .default([]),
      remove: z
        .array(z.enum(addWildCardOptions(capabilities)))
        .optional()
        .default([]),
    })
    .optional()
    .default({ add: [], remove: [] });

const relationshipsGroupSchema = <
  R extends readonly string[],
  C extends string,
>(
  relationships: R,
  capabilities: [C, ...C[]],
) =>
  z.object(
    Object.fromEntries(
      relationships.map((relationship) => [
        relationship,
        capabilitiesGroupSchema(capabilities),
      ]),
    ),
  );

export const capabilitiesConfigSchema = z.object({
  post: relationshipsGroupSchema(postRelationships, [...postCapabilities]),
  profile: relationshipsGroupSchema(profileRelationships, [
    ...profileCapabilities,
    ...postCapabilities,
  ]),
  report: relationshipsGroupSchema(reportRelationships, [
    ...reportCapabilities,
  ]),
  accessToken: relationshipsGroupSchema(accessTokenRelationships, [
    ...accessTokenCapabilities,
  ]),
});
export const capabilitiesConfigSchemaFactory = (_sanitize?: boolean) =>
  z.object({
    post: relationshipsGroupSchema(postRelationships, [...postCapabilities]),
    profile: relationshipsGroupSchema(profileRelationships, [
      ...profileCapabilities,
      ...postCapabilities,
    ]),
    report: relationshipsGroupSchema(reportRelationships, [
      ...reportCapabilities,
    ]),
    accessToken: relationshipsGroupSchema(accessTokenRelationships, [
      ...accessTokenCapabilities,
    ]),
  });
export type CapabilitiesConfig = z.infer<typeof capabilitiesConfigSchema>;
export type CapabilitiesConfigInput = z.input<typeof capabilitiesConfigSchema>;

export interface MediaStorage {
  store: (data: ArrayBuffer | SharedArrayBuffer) => Promise<string>;
  /**
   * Stream-based variant of {@link MediaStorage.store}. Consumes the given
   * web `ReadableStream`, hashes its bytes while writing them straight to disk,
   * and resolves to the resulting content-addressed key plus the byte count
   * that was actually written. This avoids buffering the full payload in
   * memory before persisting it, which matters for large media uploads.
   *
   * The chunk type is intentionally untyped here: the DOM lib's
   * `ReadableStream<Uint8Array>` and `node:stream/web`'s ditto are
   * structurally identical at runtime but TypeScript treats them as
   * incompatible, so leaving the chunk type open keeps both call sites
   * — `File.stream()` in the request handler and `Readable.fromWeb` in the
   * Node implementation — assignable without explicit casts at the boundary.
   */
  storeStream: (
    stream: ReadableStream,
  ) => Promise<{ key: string; size: number }>;
  getPath: (id: string, filename: string) => string;
  getStream: (id: string) => Promise<ReadableStream>;
  getData: (id: string) => Promise<ArrayBuffer | SharedArrayBuffer>;
  isLocal: () => boolean;
}
