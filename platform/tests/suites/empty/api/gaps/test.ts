import { expect, test } from '@playwright/test';
import {
  apiHeaders,
  createGroup,
  createNote,
  createQuestion,
  currentProfile,
  loginUser,
  patchAdminConfig,
  registerUser,
  requestValidationEmail,
  uniqueHandle,
  validateEmailToken,
} from '../../../../helpers/api';
import {
  clearMailpit,
  extractFromMailpitMessage,
  waitForMailpitMessage,
} from '../../../../helpers/mailpit';

const owner = {
  email: 'test@test.com',
  password: 'testtest',
};

const memberCaps = {
  local: {
    add: [
      'core-groups-read',
      'core-posts-read',
      'core-groups-join',
      'core-posts-react',
      'core-posts-reply',
      'core-posts-rsvp',
      'core-posts-vote',
    ],
  },
  member: {
    add: [
      'core-posts-create-*',
      'core-posts-reply',
      'core-posts-rsvp',
      'core-posts-vote',
    ],
    remove: ['core-posts-create-event'],
  },
  moderator: { add: ['core-posts-*'] },
  admin: {
    add: [
      'core-posts-*',
      'core-groups-read',
      'core-groups-update',
      'core-groups-join',
      'core-groups-leave',
      'core-groups-addMember',
      'core-groups-removeMember',
      'core-groups-changeMemberRole',
    ],
  },
  owner: { add: ['core-posts-*', 'core-groups-*'] },
};

type ApiRequest = Parameters<typeof registerUser>[0];

/** Promote without Mailpit — admin role assignment is enough for caps under test. */
const promoteToMemberViaAdmin = async (
  request: ApiRequest,
  adminToken: string,
  profileId: string,
) => {
  const rolesResponse = await request.get(
    '/api/openpeeps/core/v1/admin/roles',
    { headers: apiHeaders(adminToken) },
  );
  expect(rolesResponse.ok(), await rolesResponse.text()).toBeTruthy();
  const roles = (await rolesResponse.json()) as Array<{ key: string }>;
  const memberRole = roles.find((role) => role.key === 'member');
  expect(memberRole, 'member role missing').toBeTruthy();

  const update = await request.put(
    `/api/openpeeps/core/v1/admin/profiles/${profileId}/roles`,
    {
      headers: apiHeaders(adminToken),
      data: { roles: [memberRole] },
    },
  );
  expect(update.ok(), await update.text()).toBeTruthy();
};

const registerMember = async (request: ApiRequest) => {
  const { token: ownerToken } = await loginUser(
    request,
    owner.email,
    owner.password,
  );
  const handle = uniqueHandle('gap');
  const email = `${handle}@openpeeps.test`;
  const { token } = await registerUser(request, {
    handle,
    email,
    password: 'testtest12',
  });
  const profile = await currentProfile(request, token);
  await promoteToMemberViaAdmin(request, ownerToken, profile.id);
  return { token, handle, email };
};

test.describe('API coverage gaps', () => {
  test('health and server info are public', async ({ request }) => {
    const health = await request.get('/health');
    expect(health.ok()).toBeTruthy();
    expect(await health.json()).toMatchObject({ status: 'ok' });

    const info = await request.get('/api/openpeeps/core/v1/server/info');
    expect(info.ok()).toBeTruthy();
    const body = (await info.json()) as {
      communityConfig?: { info?: { name?: string } };
      publicContent?: boolean;
    };
    expect(body.communityConfig?.info?.name).toBeTruthy();
    expect(typeof body.publicContent).toBe('boolean');
  });

  test('protected routes reject missing Bearer', async ({ request }) => {
    const paths = [
      '/api/openpeeps/core/v1/profiles/current',
      '/api/openpeeps/core/v1/posts/feeds/my',
      '/api/openpeeps/core/v1/conversations',
      '/api/openpeeps/core/v1/admin/stats',
      '/api/openpeeps/core/v1/search/posts?q=test',
    ];

    for (const path of paths) {
      const response = await request.get(path);
      expect(
        response.status(),
        `${path} should require auth`,
      ).toBeGreaterThanOrEqual(401);
      expect(response.status()).toBeLessThan(500);
    }
  });

  test('pending member cannot access admin stats', async ({ request }) => {
    const handle = uniqueHandle('pend');
    const { token } = await registerUser(request, {
      handle,
      email: `${handle}@openpeeps.test`,
      password: 'testtest12',
    });
    const response = await request.get('/api/openpeeps/core/v1/admin/stats', {
      headers: apiHeaders(token),
    });
    expect(response.status()).toBe(403);
  });

  test('bad login credentials fail', async ({ request }) => {
    const response = await request.post('/api/openpeeps/core/v1/auth/login', {
      data: { email: owner.email, password: 'wrong-password' },
    });
    expect([401, 403, 404]).toContain(response.status());
  });

  test('closed registration rejects signup without invite', async ({
    request,
  }) => {
    const { token: ownerToken } = await loginUser(
      request,
      owner.email,
      owner.password,
    );

    // PATCH replaces the stored overlay. Do not round-trip GET's sanitized
    // merged config (secrets become '*********') or the server breaks.
    try {
      await patchAdminConfig(request, ownerToken, 'openpeeps', 'core', {
        server: { signUpsOpen: false },
      });

      const handle = uniqueHandle('closed');
      const response = await request.post(
        '/api/openpeeps/core/v1/auth/register',
        {
          data: {
            handle,
            displayName: handle,
            email: `${handle}@openpeeps.test`,
            password: 'testtest12',
            privacyPolicyAccepted: true,
          },
        },
      );
      expect(response.status(), await response.text()).toBe(403);
    } finally {
      await patchAdminConfig(request, ownerToken, 'openpeeps', 'core', {
        server: { signUpsOpen: true },
      });
    }
  });

  test('create question, vote, and undo vote', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const question = await createQuestion(
      request,
      token,
      `Favorite letter ${uniqueHandle('q')}`,
      ['A', 'B', 'C'],
    );

    const vote = await request.post(
      `/api/openpeeps/core/v1/posts/${question.id}/vote`,
      {
        headers: apiHeaders(token),
        data: { selection: [0] },
      },
    );
    expect(vote.ok(), await vote.text()).toBeTruthy();

    const undo = await request.post(
      `/api/openpeeps/core/v1/posts/${question.id}/vote`,
      {
        headers: apiHeaders(token),
        data: { selection: [] },
      },
    );
    expect(undo.ok(), await undo.text()).toBeTruthy();
  });

  test('repost a note', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const note = await createNote(
      request,
      token,
      `Repost me ${uniqueHandle('rp')}`,
    );

    const repost = await request.post(
      `/api/openpeeps/core/v1/posts/${note.id}/reposts`,
      {
        headers: apiHeaders(token),
        data: {},
      },
    );
    expect(repost.ok(), await repost.text()).toBeTruthy();

    const reposts = await request.get(
      `/api/openpeeps/core/v1/posts/${note.id}/reposts`,
      { headers: apiHeaders(token) },
    );
    expect(reposts.ok()).toBeTruthy();
    const list = await reposts.json();
    expect(Array.isArray(list) ? list.length : 0).toBeGreaterThan(0);
  });

  test('share a group post into a second group as a link note (#1851)', async ({
    request,
  }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const sourceHandle = uniqueHandle('gsrc');
    const targetHandle = uniqueHandle('gtgt');
    const sourceGroup = await createGroup(request, token, {
      handle: sourceHandle,
      displayName: `Source ${sourceHandle}`.slice(0, 30),
      capabilities: memberCaps,
    });
    const targetGroup = await createGroup(request, token, {
      handle: targetHandle,
      displayName: `Target ${targetHandle}`.slice(0, 30),
      capabilities: memberCaps,
    });

    const source = await request.post('/api/openpeeps/core/v1/posts', {
      headers: apiHeaders(token),
      data: {
        type: 'note',
        visibility: 'local',
        groupId: sourceGroup.id,
        data: { type: 'note', content: `Cross-share me into ${targetHandle}` },
      },
    });
    expect(source.ok(), await source.text()).toBeTruthy();
    const sourcePost = (await source.json()) as {
      id: string;
      visibility: string;
      groupId: string | null;
    };
    // Group posts are stored with visibility=group, never the feed visibility.
    expect(sourcePost.visibility).toBe('group');
    expect(sourcePost.groupId).toBe(sourceGroup.id);

    // Cross-visibility sharing is link-only, never a repost: the share into
    // the second group is a brand-new group note whose content is the source
    // post's link (no `repostId`, no copied content).
    const share = await request.post('/api/openpeeps/core/v1/posts', {
      headers: apiHeaders(token),
      data: {
        type: 'note',
        visibility: 'group',
        groupId: targetGroup.id,
        data: {
          type: 'note',
          content: `https://test.openpeeps.org/posts/${sourcePost.id}`,
        },
      },
    });
    expect(share.ok(), await share.text()).toBeTruthy();
    const shared = (await share.json()) as {
      id: string;
      visibility: string;
      groupId: string | null;
      repost?: { id: string } | null;
      data: { content?: string };
    };
    expect(shared.visibility).toBe('group');
    expect(shared.groupId).toBe(targetGroup.id);
    expect(shared.id).not.toBe(sourcePost.id);
    // Link-only: the share carries no repost provenance and only the link.
    expect(shared.repost ?? null).toBeNull();
    expect(shared.data?.content).toContain(`/posts/${sourcePost.id}`);
    expect(shared.data?.content).not.toContain('Cross-share me');

    // The share lands on the target group's feed.
    const targetFeed = await request.get(
      `/api/openpeeps/core/v1/posts/by-group/${targetGroup.id}?limit=50`,
      { headers: apiHeaders(token) },
    );
    expect(targetFeed.ok(), await targetFeed.text()).toBeTruthy();
    const feed = (await targetFeed.json()) as Array<{ id: string }>;
    expect(feed.map((p) => p.id)).toContain(shared.id);

    // The source post is untouched: nothing was reposted onto it.
    const reposts = await request.get(
      `/api/openpeeps/core/v1/posts/${sourcePost.id}/reposts`,
      { headers: apiHeaders(token) },
    );
    expect(reposts.ok(), await reposts.text()).toBeTruthy();
    const repostList = (await reposts.json()) as Array<{ id: string }>;
    expect(repostList.map((p) => p.id)).not.toContain(shared.id);
  });

  test('search posts finds created content', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const needle = `searchneedle${uniqueHandle('s')}`;
    await createNote(request, token, `Hello ${needle} world`);

    await expect
      .poll(
        async () => {
          const response = await request.get(
            `/api/openpeeps/core/v1/search/posts?q=${encodeURIComponent(needle)}&limit=15&offset=0`,
            { headers: apiHeaders(token) },
          );
          if (!response.ok()) return false;
          const results = (await response.json()) as Array<{
            data?: { data?: { content?: string } };
          }>;
          return results.some((item) =>
            item.data?.data?.content?.includes(needle),
          );
        },
        { timeout: 45_000, intervals: [500, 1000, 2000] },
      )
      .toBe(true);
  });

  test('admin stats, groups list, and logs', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);

    const stats = await request.get('/api/openpeeps/core/v1/admin/stats', {
      headers: apiHeaders(token),
    });
    expect(stats.ok(), await stats.text()).toBeTruthy();

    const groups = await request.get('/api/openpeeps/core/v1/admin/groups', {
      headers: apiHeaders(token),
    });
    expect(groups.ok(), await groups.text()).toBeTruthy();

    const logs = await request.get('/api/openpeeps/core/v1/admin/logs', {
      headers: apiHeaders(token),
    });
    expect(logs.ok(), await logs.text()).toBeTruthy();
  });

  test('pin post globally then clear pin', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const note = await createNote(
      request,
      token,
      `Pinned ${uniqueHandle('pin')}`,
    );

    const pin = await request.patch(
      '/api/openpeeps/core/v1/admin/pinned-post',
      {
        headers: apiHeaders(token),
        data: { postId: note.id },
      },
    );
    expect(pin.ok(), await pin.text()).toBeTruthy();

    const unpin = await request.patch(
      '/api/openpeeps/core/v1/admin/pinned-post',
      {
        headers: apiHeaders(token),
        data: { postId: '' },
      },
    );
    expect(unpin.ok(), await unpin.text()).toBeTruthy();
  });

  test('pin own post on profile then replace then unpin', async ({
    request,
  }) => {
    const { token, handle } = await registerMember(request);
    const first = await createNote(
      request,
      token,
      `Profile pin ${uniqueHandle('pp1')}`,
    );
    const second = await createNote(
      request,
      token,
      `Profile pin ${uniqueHandle('pp2')}`,
    );

    const { token: otherToken } = await registerMember(request);
    const otherNote = await createNote(
      request,
      otherToken,
      `Other ${uniqueHandle('ppx')}`,
    );

    const pinOther = await request.patch(
      '/api/openpeeps/core/v1/profiles/current/pinned-post',
      {
        headers: apiHeaders(token),
        data: { postId: otherNote.id },
      },
    );
    expect(pinOther.status()).toBe(403);

    const pinFirst = await request.patch(
      '/api/openpeeps/core/v1/profiles/current/pinned-post',
      {
        headers: apiHeaders(token),
        data: { postId: first.id },
      },
    );
    expect(pinFirst.ok(), await pinFirst.text()).toBeTruthy();

    const afterFirst = await request.get(
      `/api/openpeeps/core/v1/profiles/by-handle/${handle}`,
      { headers: apiHeaders(token) },
    );
    expect(afterFirst.ok(), await afterFirst.text()).toBeTruthy();
    expect(
      (await afterFirst.json()) as { pinnedPostId?: string },
    ).toMatchObject({ pinnedPostId: first.id });

    const pinSecond = await request.patch(
      '/api/openpeeps/core/v1/profiles/current/pinned-post',
      {
        headers: apiHeaders(token),
        data: { postId: second.id },
      },
    );
    expect(pinSecond.ok(), await pinSecond.text()).toBeTruthy();

    const afterSecond = await request.get(
      '/api/openpeeps/core/v1/profiles/current',
      { headers: apiHeaders(token) },
    );
    expect(afterSecond.ok(), await afterSecond.text()).toBeTruthy();
    expect(
      (await afterSecond.json()) as { pinnedPostId?: string },
    ).toMatchObject({ pinnedPostId: second.id });

    const unpin = await request.patch(
      '/api/openpeeps/core/v1/profiles/current/pinned-post',
      {
        headers: apiHeaders(token),
        data: { postId: '' },
      },
    );
    expect(unpin.ok(), await unpin.text()).toBeTruthy();

    const afterUnpin = await request.get(
      `/api/openpeeps/core/v1/profiles/by-handle/${handle}`,
      { headers: apiHeaders(token) },
    );
    expect(afterUnpin.ok(), await afterUnpin.text()).toBeTruthy();
    const unpinned = (await afterUnpin.json()) as { pinnedPostId?: string };
    expect(unpinned.pinnedPostId || '').toBe('');
  });

  test('announce a local post', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const note = await createNote(
      request,
      token,
      `Announce ${uniqueHandle('an')}`,
    );

    const announce = await request.post(
      `/api/openpeeps/core/v1/admin/posts/${note.id}/announce`,
      { headers: apiHeaders(token), data: {} },
    );
    expect(announce.ok(), await announce.text()).toBeTruthy();
  });

  test('personal access token create, list, and revoke', async ({
    request,
  }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const name = `pat-${uniqueHandle('t')}`;

    const create = await request.post(
      '/api/openpeeps/core/v1/profiles/current/access-tokens',
      {
        headers: apiHeaders(token),
        data: {
          name,
          description: 'integration gap coverage',
          expirationTime: '30d',
          scopes: [
            { scopeLevel: 'read', resource: { type: 'posts', id: '*' } },
          ],
        },
      },
    );
    expect(create.ok(), await create.text()).toBeTruthy();
    const created = (await create.json()) as { id: string };
    expect(created.id).toBeTruthy();

    const list = await request.get(
      '/api/openpeeps/core/v1/profiles/current/access-tokens',
      { headers: apiHeaders(token) },
    );
    expect(list.ok()).toBeTruthy();
    const tokens = (await list.json()) as Array<{ id: string; name?: string }>;
    expect(tokens.some((entry) => entry.id === created.id)).toBe(true);

    const revoke = await request.delete(
      `/api/openpeeps/core/v1/profiles/current/access-tokens/${created.id}`,
      { headers: apiHeaders(token) },
    );
    expect(revoke.ok(), await revoke.text()).toBeTruthy();
  });

  test('service access token create and revoke', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const name = `svc-${uniqueHandle('s')}`;

    const create = await request.post(
      '/api/openpeeps/core/v1/admin/service-access-tokens',
      {
        headers: apiHeaders(token),
        data: {
          name,
          description: 'service gap coverage',
          expirationTime: '30d',
          scopes: [{ scopeLevel: 'read', resource: { type: '*', id: '*' } }],
        },
      },
    );
    expect(create.ok(), await create.text()).toBeTruthy();
    const created = (await create.json()) as { id: string };
    expect(created.id).toBeTruthy();

    const revoke = await request.delete(
      `/api/openpeeps/core/v1/admin/service-access-tokens/${created.id}`,
      { headers: apiHeaders(token) },
    );
    expect(revoke.ok(), await revoke.text()).toBeTruthy();
  });

  test('mark all notifications as seen', async ({ request }) => {
    // Creating notifications requires the once-queue worker; user-actions
    // covers follow→notification. This case covers the mark-all-seen route.
    const { token } = await loginUser(request, owner.email, owner.password);
    const markSeen = await request.put(
      '/api/openpeeps/core/v1/profiles/current/notifications/mark-all-seen',
      { headers: apiHeaders(token), data: {} },
    );
    expect(markSeen.ok(), await markSeen.text()).toBeTruthy();
  });

  test('notification feed excludeTypes filters GET and spares the mark-all PUT', async ({
    request,
  }) => {
    // End-to-end bridge for the per-type feed filter (#354). A fresh member
    // follows the owner — the same follow→notification setup as the
    // user-actions suite, which passes in CI. Other tests in this shard may
    // add their own follow notifications to the owner, so every assertion
    // identifies *this* notification by `senderProfile.id` instead of by
    // type or count.
    const { token: ownerToken } = await loginUser(
      request,
      owner.email,
      owner.password,
    );
    const ownerProfile = await currentProfile(request, ownerToken);

    const handle = uniqueHandle('excl');
    const email = `${handle}@openpeeps.test`;
    const { token: memberToken } = await registerUser(request, {
      handle,
      email,
      password: 'testtest12',
    });
    await clearMailpit();
    await requestValidationEmail(request, memberToken);
    const validationMail = await waitForMailpitMessage(
      (message) =>
        message.To.some((to) => to.Address === email) &&
        /validate your email/i.test(message.Subject),
      { timeoutMs: 45_000 },
    );
    const validationToken = await extractFromMailpitMessage(
      validationMail.ID,
      /[?&]token=([^&"'>\s]+)/i,
    );
    expect((await validateEmailToken(request, validationToken)).success).toBe(
      true,
    );
    const memberProfile = await currentProfile(request, memberToken);

    const follow = await request.post(
      `/api/openpeeps/core/v1/profiles/${ownerProfile.id}/follow`,
      { headers: apiHeaders(memberToken), data: {} },
    );
    expect(follow.ok(), await follow.text()).toBeTruthy();

    // Wait for the once-queue worker to create the follow notification.
    const findMyNotification = async () => {
      const response = await request.get(
        `/api/openpeeps/core/v1/profiles/current/notifications?limit=100`,
        { headers: apiHeaders(ownerToken) },
      );
      expect(response.ok(), await response.text()).toBeTruthy();
      const feed = (await response.json()) as Array<{
        type: string;
        seen?: boolean;
        senderProfile?: { id: string };
      }>;
      return feed.find(
        (n) => n.type === 'follow' && n.senderProfile?.id === memberProfile.id,
      );
    };
    await expect
      .poll(async () => Boolean(await findMyNotification()), {
        timeout: 45_000,
        intervals: [500, 1000, 2000],
      })
      .toBe(true);

    // `?excludeTypes=follow` hides this follow notification, while excluding
    // an unrelated type leaves it in place (type-specific).
    const excludeFollow = await request.get(
      `/api/openpeeps/core/v1/profiles/current/notifications?limit=100&excludeTypes=follow`,
      { headers: apiHeaders(ownerToken) },
    );
    expect(excludeFollow.ok(), await excludeFollow.text()).toBeTruthy();
    const withFollowExcluded = (await excludeFollow.json()) as Array<{
      type: string;
      senderProfile?: { id: string };
    }>;
    expect(
      withFollowExcluded.some(
        (n) => n.type === 'follow' && n.senderProfile?.id === memberProfile.id,
      ),
    ).toBe(false);
    const excludeOther = await request.get(
      `/api/openpeeps/core/v1/profiles/current/notifications?limit=100&excludeTypes=reaction`,
      { headers: apiHeaders(ownerToken) },
    );
    expect(excludeOther.ok(), await excludeOther.text()).toBeTruthy();
    const withOtherExcluded = (await excludeOther.json()) as Array<{
      type: string;
      senderProfile?: { id: string };
    }>;
    expect(
      withOtherExcluded.some(
        (n) => n.type === 'follow' && n.senderProfile?.id === memberProfile.id,
      ),
    ).toBe(true);

    // Mark-all-seen with the same exclusion leaves this notification unseen.
    const markSeen = await request.put(
      '/api/openpeeps/core/v1/profiles/current/notifications/mark-all-seen?excludeTypes=follow',
      { headers: apiHeaders(ownerToken), data: {} },
    );
    expect(markSeen.ok(), await markSeen.text()).toBeTruthy();

    // Still present in the feed (hidden types are the ones excluded from the
    // view) and not marked seen: an unseen notification omits `seen` (the
    // schema is `z.boolean().optional()`), so assert falsy, not `false`.
    const after = await findMyNotification();
    expect(after).toBeTruthy();
    expect(after?.seen).toBeFalsy();
  });

  test('RSVP tentative and no cycle', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const start = new Date(Date.now() + 120_000).toISOString();
    const end = new Date(Date.now() + 3_600_000).toISOString();
    const create = await request.post('/api/openpeeps/core/v1/posts', {
      headers: apiHeaders(token),
      data: {
        type: 'event',
        visibility: 'local',
        data: {
          type: 'event',
          name: `RSVP cycle ${uniqueHandle('ev')}`,
          content: 'rsvp cycle',
          start,
          end,
          wholeDay: false,
        },
      },
    });
    expect(create.ok(), await create.text()).toBeTruthy();
    const event = (await create.json()) as { id: string };

    for (const response of ['tentative', 'no', 'yes'] as const) {
      const rsvp = await request.post(
        `/api/openpeeps/core/v1/posts/${event.id}/rsvp`,
        {
          headers: apiHeaders(token),
          data: { response },
        },
      );
      expect(rsvp.ok(), await rsvp.text()).toBeTruthy();
    }
  });

  test('duplicate profile handle returns conflict', async ({ request }) => {
    const { token: ownerToken } = await loginUser(
      request,
      owner.email,
      owner.password,
    );
    const ownerProfile = await currentProfile(request, ownerToken);
    const { token: memberToken } = await registerMember(request);

    const duplicate = await request.patch(
      '/api/openpeeps/core/v1/profiles/current',
      {
        headers: apiHeaders(memberToken),
        data: {
          handle: ownerProfile.handle,
          type: 'local',
        },
      },
    );
    expect(duplicate.status()).toBe(409);
    const body = (await duplicate.json()) as { message?: string };
    expect(body.message).toBe('profiles.handleExists');
  });

  test('duplicate group handle returns conflict', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const handle = uniqueHandle('dup');
    await createGroup(request, token, {
      handle,
      displayName: `Dup ${handle}`.slice(0, 30),
      capabilities: memberCaps,
    });

    const duplicate = await request.post('/api/openpeeps/core/v1/groups', {
      headers: apiHeaders(token),
      data: {
        handle,
        displayName: `Other ${handle}`.slice(0, 30),
        discoverable: true,
        capabilities: memberCaps,
      },
    });
    expect([409, 422]).toContain(duplicate.status());
  });

  test('handles are unique regardless of capitalization (#2541)', async ({
    request,
  }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const { token: memberToken, handle: memberHandle } =
      await registerMember(request);
    const groupBody = (handle: string) => ({
      handle,
      displayName: `Case ${handle}`.slice(0, 30),
      discoverable: true,
      capabilities: memberCaps,
    });
    const taken = await createGroup(
      request,
      token,
      groupBody(uniqueHandle('cs1')),
    );
    const edited = await createGroup(
      request,
      token,
      groupBody(uniqueHandle('cs2')),
    );
    const headers = apiHeaders(token);
    const groupsUrl = '/api/openpeeps/core/v1/groups';

    for (const handle of [taken.handle, memberHandle]) {
      const data = groupBody(handle.toUpperCase());
      const created = await request.post(groupsUrl, { headers, data });
      expect(created.status(), await created.text()).toBe(409);
      const updated = await request.put(`${groupsUrl}/${edited.id}`, {
        headers,
        data,
      });
      expect(updated.status(), await updated.text()).toBe(409);
    }

    const renamedMember = await request.patch(
      '/api/openpeeps/core/v1/profiles/current',
      {
        headers: apiHeaders(memberToken),
        data: { handle: taken.handle.toUpperCase(), type: 'local' },
      },
    );
    expect(renamedMember.status()).toBe(409);

    // A group may change the capitalization of its own handle.
    const recased = await request.put(`${groupsUrl}/${edited.id}`, {
      headers,
      data: groupBody(edited.handle.toUpperCase()),
    });
    expect(recased.ok(), await recased.text()).toBeTruthy();

    const found = await request.get(
      `${groupsUrl}/by-handle/${edited.handle.toLowerCase()}`,
      { headers },
    );
    expect(found.ok(), await found.text()).toBeTruthy();
    expect(await found.json()).toMatchObject({ id: edited.id });
  });

  test('group member can leave after joining', async ({ request }) => {
    const { token: ownerToken } = await loginUser(
      request,
      owner.email,
      owner.password,
    );
    const handle = uniqueHandle('lv');
    const group = await createGroup(request, ownerToken, {
      handle,
      displayName: `Leave ${handle}`.slice(0, 30),
      capabilities: memberCaps,
    });

    const { token: memberToken } = await registerMember(request);
    const join = await request.post(
      `/api/openpeeps/core/v1/groups/${group.id}/join`,
      { headers: apiHeaders(memberToken), data: {} },
    );
    expect(join.ok(), await join.text()).toBeTruthy();

    const leave = await request.delete(
      `/api/openpeeps/core/v1/groups/${group.id}/leave`,
      { headers: apiHeaders(memberToken) },
    );
    expect(leave.ok(), await leave.text()).toBeTruthy();
  });

  test('admin reopen a resolved report', async ({ request }) => {
    const { token: ownerToken } = await loginUser(
      request,
      owner.email,
      owner.password,
    );
    const { token: memberToken } = await registerMember(request);
    const memberProfile = await currentProfile(request, memberToken);
    const note = await createNote(
      request,
      memberToken,
      `Reopenable ${uniqueHandle('rr')}`,
    );

    const report = await request.post('/api/openpeeps/core/v1/reports', {
      headers: apiHeaders(ownerToken),
      data: {
        profileId: memberProfile.id,
        postIds: [note.id],
        report: {
          comment: 'reopen coverage',
          category: 'spam',
        },
      },
    });
    expect(report.ok(), await report.text()).toBeTruthy();
    const created = (await report.json()) as { id: string };

    const resolve = await request.put(
      `/api/openpeeps/core/v1/admin/reports/${created.id}/resolve`,
      {
        headers: apiHeaders(ownerToken),
        data: { resolution: 'ignore' },
      },
    );
    expect(resolve.ok(), await resolve.text()).toBeTruthy();

    const reopen = await request.put(
      `/api/openpeeps/core/v1/admin/reports/${created.id}/reopen`,
      { headers: apiHeaders(ownerToken), data: {} },
    );
    expect(reopen.ok(), await reopen.text()).toBeTruthy();
  });

  test('posts seen and unseen counts', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const note = await createNote(
      request,
      token,
      `Seen ${uniqueHandle('seen')}`,
    );

    const seen = await request.post('/api/openpeeps/core/v1/posts/seen', {
      headers: apiHeaders(token),
      data: { postIds: [note.id] },
    });
    expect(seen.ok(), await seen.text()).toBeTruthy();

    const counts = await request.get(
      '/api/openpeeps/core/v1/posts/unseen/counts',
      { headers: apiHeaders(token) },
    );
    expect(counts.ok(), await counts.text()).toBeTruthy();
  });

  test('admin delete group', async ({ request }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    const handle = uniqueHandle('dg');
    const group = await createGroup(request, token, {
      handle,
      displayName: `Delete ${handle}`.slice(0, 30),
      capabilities: memberCaps,
    });

    const del = await request.delete(
      `/api/openpeeps/core/v1/admin/groups/${group.id}`,
      { headers: apiHeaders(token) },
    );
    expect(del.ok(), await del.text()).toBeTruthy();
  });
});
