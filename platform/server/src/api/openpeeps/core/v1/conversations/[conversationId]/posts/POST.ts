import { endpoint, z } from '#lib/endpoint';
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
  type PostData,
} from '@openpeepshq/common/types';
import {
  ensureLocalProfile,
  ensurePostCapabilities,
  ensureScope,
} from '#lib/auth';
import type { RequestEvent } from '@riddl/core';
import {
  createPost,
  findLatestOneToOnePostId,
  findLatestThreadPostId,
  findPost,
  findPostsForAuth,
} from '@openpeepshq/core/posts';
import { postCreationDataSchema } from '@openpeepshq/common/types';
import {
  isOneToOneDm,
  isBlockedPair,
  validResourceCategoryPath,
} from '@openpeepshq/common/lib';

export const Input = postCreationDataSchema;
export const Output = publicPostSchema;
export const Param = z.object({
  conversationId: z.uuid(),
});

export const Error = {
  400: badRequest(),
  403: forbidden(),
  404: notFound(),
  422: unprocessableRequest(),
};

export const apiEndpoint = endpoint({ Param, Input, Output, Error }).handle(
  async (input, event: RequestEvent) => {
    const profile = await ensureLocalProfile(event);
    // Sending a direct message requires the conversations scope.
    await ensureScope(event, 'write', { type: 'conversations' });

    const post = await findPost(input.conversationId);
    if (!post) {
      throw notFound(`Post with id ${input.conversationId}`);
    }

    if (isBlockedPair(profile, post.creatorId ?? post.profile?.id)) {
      throw forbidden('error.cannotInteractBlocked', {
        errorKey: 'error.cannotInteractBlocked',
      });
    }

    await ensurePostCapabilities(event, post, ['core-posts-reply']);

    // 1:1 conversations can span several roots; reply to the newest post
    // across all of them so the message lands at the end of the merged
    // conversation and leaver-exclusion keeps working.
    const lastPostId = isOneToOneDm(post)
      ? await findLatestOneToOnePostId(post)
      : await findLatestThreadPostId(post.id);
    const [lastPost] =
      lastPostId === post.id
        ? [post]
        : await findPostsForAuth([lastPostId], event.context.authData);

    if (!lastPost?.audience?.map((m) => m.id).includes(profile.id)) {
      throw forbidden();
    }

    // The mutation layer (resolveOneToOneAudience) rebuilds the audience
    // from the thread's membership: it intersects the inherited audience
    // with the root's participants and subtracts anyone who posted a leave
    // note in the thread. That member-based rule works for pairs and groups
    // alike, and holds for every post after a leave — not only the one
    // directly following it — so the endpoint no longer needs its own
    // leave-post filtering copy. Leavers are still blocked from posting
    // themselves by the audience check above.
    const baseAudience: { id: string }[] =
      input?.audience ?? lastPost?.audience ?? [];

    const postData = postDataInputUnionSchema.parse(input.data);
    if (
      postData.type === 'resource' &&
      !validResourceCategoryPath(postData.categoryPath)
    ) {
      throw badRequest('invalidCategoryPath', {
        errorKey: 'error.invalidCategoryPath',
      });
    }
    const object: PostData = postDataSchema.parse({
      ...input,
      creatorId: profile.id,
      visibility: 'direct',
    });

    return await createPost(postData, profile, object, {
      inReplyToId: lastPost.id,
      audience: (baseAudience.length ? baseAudience : null) as never,
    }).catch(rethrowIfOpenpeepsError);
  },
);
