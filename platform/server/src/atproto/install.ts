import type { Server as HttpServer } from 'node:http';
import type { Express } from 'express';
import express from 'express';
import type {
  PostWithMeta,
  Profile,
  ProfileWithMeta,
  ReactionData,
} from '@openpeepshq/common/types';
import {
  atprotoIsActive,
  deleteProjectedFollow,
  deleteProjectedLike,
  projectFollow,
  projectLike,
  projectProfile,
  projectPublicNote,
} from '@openpeepshq/core/atproto';
import { hub } from '@openpeepshq/core/events';
import { logger } from '@openpeepshq/core/log';
import { mountWellKnown } from './wellKnown';
import { mountOauth } from './oauth';
import { atprotoXrpcRouter } from './xrpc';
import { attachSubscribeRepos } from './subscribe';

const log = logger('server:atproto');

export const installAtproto = async (
  app: Express,
): Promise<((server: HttpServer) => void) | undefined> => {
  if (!(await atprotoIsActive())) {
    log.info('AT Protocol is inactive');
    return undefined;
  }

  mountWellKnown(app);
  app.use('/oauth', express.json());
  app.use('/oauth', express.urlencoded({ extended: true }));
  mountOauth(app);

  const xrpc = atprotoXrpcRouter();
  app.use('/xrpc', xrpc);

  hub.on('profileCreated', (profile: Profile) => {
    void projectProfile(profile).catch((error: unknown) => {
      log.error('Failed to project profile', error);
    });
  });
  hub.on('postCreated', (post: PostWithMeta) => {
    void projectPublicNote(post).catch((error: unknown) => {
      log.error('Failed to project public note', error);
    });
  });
  // A web edit of an already-public note emits `postUpdated`; re-projecting
  // here keeps the AT record (text, embed, cid) in step with the local post.
  // `projectPublicNote` re-checks visibility/deletion itself and writes an
  // `update` op for an existing rkey, so a since-privatized or deleted post
  // neither re-surfaces a public record nor clobbers the delete/retract path
  // (deletePost retracts the projection directly).
  hub.on('postUpdated', (post: PostWithMeta) => {
    void projectPublicNote(post).catch((error: unknown) => {
      log.error('Failed to re-project public note', error);
    });
  });
  hub.on('followCreated', (follower: Profile, followed: Profile) => {
    void projectFollow(follower, followed as ProfileWithMeta).catch(
      (error: unknown) => {
        log.error('Failed to project follow', error);
      },
    );
  });
  hub.on(
    'reactionCreated',
    (profile: Profile, post: PostWithMeta, data: ReactionData) => {
      void projectLike(profile, post, data.reaction).catch((error: unknown) => {
        log.error('Failed to project like', error);
      });
    },
  );
  hub.on('profileSettingsUpdated', (profileId: string) => {
    void import('@openpeepshq/core/profiles')
      .then(({ findProfile }) => findProfile(profileId))
      .then((profile) => (profile ? projectProfile(profile) : null))
      .catch((error: unknown) => {
        log.error('Failed to refresh AT profile', error);
      });
  });
  // Local retreats retract the projection the create side wrote, so a
  // local un-like / un-follow round-trips through `at_records` (and the
  // `subscribeRepos` stream) the same way the remote delete ops do.
  hub.on('reactionDeleted', (profile: Profile, post: PostWithMeta) => {
    void deleteProjectedLike(profile, post).catch((error: unknown) => {
      log.error('Failed to retract projected like', error);
    });
  });
  hub.on('followDeleted', (follower: Profile, followed: Profile) => {
    void deleteProjectedFollow(follower, followed).catch((error: unknown) => {
      log.error('Failed to retract projected follow', error);
    });
  });

  // `hub.on` subscribes to Redis asynchronously, so an `emit` fired before
  // these subscriptions settle is silently lost — the same race the
  // federation installer documents. Awaiting `hub.ready()` here (server
  // startup, before `app.listen`) closes the window: by the time writes are
  // accepted, every AT projection handler has a live subscription.
  await hub.ready();

  log.info('AT Protocol mounted at /xrpc');
  return attachSubscribeRepos;
};

export { attachSubscribeRepos };
