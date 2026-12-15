import { ZOD_MESSAGE_CODES } from '@openpeepshq/common';
import { deleteAccountRequestSchema } from '@openpeepshq/common/types';
import type { RequestEvent } from '@riddl/core';
import { ensureAccount } from '#lib/auth';
import { auditAction } from '#lib/audit';
import { badRequest, forbidden } from '#lib/errors';
import { checkPassword, deleteAccount } from '@openpeepshq/core/accounts';
import { deleteProfile, findProfile } from '@openpeepshq/core/profiles';

/**
 * Riddl's body parser treats DELETE as bodyless (it returns an empty object
 * without reading the request, and skips `Input` validation), so the
 * password the client sends in the DELETE body never reaches the handler.
 * This would make `checkPassword(account, undefined)` throw for every
 * authenticated request (500 for wrong, correct, and missing passwords).
 * Read and validate the raw body here instead.
 *
 * Returns `string`, not the schema type: the handler's single use of the
 * body is the password string for re-authentication.
 *
 * Empty and unparseable bodies carry distinct message codes
 * (`validation.bodyRequired` vs `validation.invalidJson`) because they have
 * different fixes on the client side: an empty DELETE body means the client
 * never sent one at all, while `invalidJson` means it sent something that
 * was not the JSON object the schema expects. Both are registered in
 * `ZOD_MESSAGE_CODES` (`@openpeepshq/common`) — reuse an existing code
 * before coining a new one, so message copy stays single-sourced and
 * localizable.
 */
const readDeletePassword = async (event: RequestEvent): Promise<string> => {
  const text = await event.request.text();
  if (!text.trim()) {
    throw badRequest(ZOD_MESSAGE_CODES.bodyRequired);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw badRequest(ZOD_MESSAGE_CODES.invalidJson);
  }

  const parsed = deleteAccountRequestSchema.safeParse(raw);
  if (!parsed.success) {
    // One field today; join all issues so the message stays complete if the
    // schema grows.
    throw badRequest(parsed.error.issues.map((i) => i.message).join(', '), {
      errorKey: 'error.validation',
    });
  }
  return parsed.data.password;
};

/**
 * Self-delete, strictly scoped to the authenticated account:
 * re-authenticate with the current password, then remove the account
 * (hard-delete: credentials, push subscriptions) and the profile the
 * session acts as (soft-delete). An account controls `profiles` via the
 * many-to-many `controls` edge, so only the current profile is removed —
 * profiles also controlled by other accounts keep working, and any other
 * profile of this account is left behind (the account no longer exists to
 * control it). The admin account delete removes no profile at all; posts
 * and DMs are kept in both cases (see #1764). A wrong password surfaces
 * the shared login i18n key (`auth.login.invalidCredentials`), like the
 * other auth rejections.
 */
export const deleteCurrentAccountHandler = async (
  // Positional only: Riddl's `handle` adapter always calls handlers as
  // `(input, event)`, so the first parameter exists to keep `event` second.
  // DELETE bodies are not parsed by Riddl (read manually in
  // `readDeletePassword`), so the input object is empty here.
  _requestBody: unknown,
  event: RequestEvent,
): Promise<{ success: true }> => {
  const account = ensureAccount(event);

  const password = await readDeletePassword(event);
  const passwordOk = await checkPassword(account, password);
  if (!passwordOk) {
    // Same envelope as the login rejection (dot-key `message` plus the
    // `errorKey` the client resolves with `t()`); the `forbidden` factory
    // only emits `message`, so the key is passed explicitly.
    throw forbidden('auth.login.invalidCredentials', {
      errorKey: 'auth.login.invalidCredentials',
    });
  }

  const currentProfileId = event.context.currentProfile?.id;
  await deleteAccount(account);

  if (currentProfileId) {
    const profile = await findProfile(currentProfileId);
    if (profile) {
      await deleteProfile(profile.id);
    }
  }

  if (event.context.currentProfile) {
    void auditAction(event, event.context.currentProfile, {
      action: 'account.selfDelete',
      targetType: 'account',
      targetId: account.id,
      targetLabel: account.email,
    });
  }

  return { success: true };
};
