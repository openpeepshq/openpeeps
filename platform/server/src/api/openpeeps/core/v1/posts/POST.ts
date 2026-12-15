import { endpoint } from '#lib/endpoint';
import {
  badRequest,
  forbidden,
  notFound,
  rethrowIfOpenpeepsError,
  unprocessableRequest,
} from '#lib/errors';
import {
  publicPostSchema,
  postDataInputUnionSchema,
  postDataSchema,
} from '@openpeepshq/common/types';
import { ensureLocalProfile, ensurePostCapabilities } from '#lib/auth';
import type { RequestEvent } from '@riddl/core';
import { createPost, findPost } from '@openpeepshq/core/posts';
import { postCreationDataSchema } from '@openpeepshq/common/types';
import {
  canCreatePost,
  validResourceCategoryPath,
} from '@openpeepshq/common/lib';
import { findGroup } from '@openpeepshq/core/groups';

export const Input = postCreationDataSchema;
export const Output = publicPostSchema;

export const Error = {
  400: badRequest(),
  403: forbidden(),
  404: notFound(),
  422: unprocessableRequest(),
};

export const apiEndpoint = endpoint({ Input, Output, Error }).handle(
  async (input, event: RequestEvent) => {
    const profile = await ensureLocalProfile(event);

    const postData = postDataInputUnionSchema.parse(input.data);
    if (
      postData.type === 'resource' &&
      !validResourceCategoryPath(postData.categoryPath)
    ) {
      throw badRequest('invalidCategoryPath', {
        errorKey: 'error.invalidCategoryPath',
      });
    }
    const object = postDataSchema.parse({ ...input, creatorId: profile.id });
    const { inReplyToId, mentions, groupId, audience, draft } = input;

    if (postData.type !== object.type) {
      object.type = postData.type;
    }

    // For replies, check core-posts-reply on the parent post instead of
    // post-creation capabilities (issue #2443).
    if (inReplyToId) {
      const parentPost = await findPost(inReplyToId);
      if (!parentPost) {
        throw notFound({ errorKey: 'error.postDeleted' });
      }
      await ensurePostCapabilities(event, parentPost, ['core-posts-reply']);
    } else {
      // New posts still need create capabilities.
      if (
        !canCreatePost(
          event.context.authData,
          object.type,
          object.visibility,
          (groupId && (await findGroup(groupId))) || undefined,
        )
      ) {
        throw forbidden('postCreateForbidden', {
          errorKey: 'error.postCreateForbidden',
        });
      }
    }

    return await createPost(postData, profile, object, {
      inReplyToId,
      mentions,
      groupId,
      audience,
      draft,
    }).catch(rethrowIfOpenpeepsError);
  },
);
