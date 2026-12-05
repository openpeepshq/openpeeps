import { Image } from 'lucide-react';
import { getPostActionAvailability } from '@openpeepshq/common';
import type { PublicPost } from '@openpeepshq/common/types';
import { useT } from '../../i18n';
import { useAuthData, useCurrentProfile } from '../layout/IdentityContext';
import { Avatar } from '../profile';
import { useCapabilities } from '../server-data';
import { useReplyModal } from './post-form/ReplyModalContext';
import { useSignUpLoginModal } from '../accounts/SignUpLoginModalContext';

export interface ReplyBoxProps {
  post: PublicPost;
}

export function ReplyBox({ post }: ReplyBoxProps) {
  const t = useT();
  const profile = useCurrentProfile();
  const authData = useAuthData();
  const capabilities = useCapabilities();
  const { openReply } = useReplyModal();
  const { openSignUpLogin } = useSignUpLoginModal();

  // Same gate as the Reply footer button (useFeedPostActions.reply): a signed-in
  // user without reply capability must not get the composer, not just a disabled
  // button — the box used to open it unconditionally.
  const canReply = getPostActionAvailability(
    authData,
    post,
    capabilities,
  ).canReply;

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (profile) {
      if (!canReply) return;
      openReply(post);
    } else {
      openSignUpLogin();
    }
  };

  return (
    <button
      type="button"
      disabled={canReply === false}
      title={
        profile
          ? t('posts.replyBox.reply', { defaultValue: 'Reply' })
          : t('posts.replyBox.logInToReply', {
              defaultValue: 'Log in to reply',
            })
      }
      onClick={handleClick}
      className="flex w-full items-center gap-x-2 border-b-2 p-5"
    >
      <Avatar profile={profile} size={2.5} />
      <span className="bg-surface-2 hover:bg-border-2 flex h-max w-full items-center justify-between rounded-full border-b border-t p-5">
        <span>
          {t('posts.replyBox.addReplyPlaceholder', {
            defaultValue: 'Add a reply…',
          })}
        </span>
        <Image size={24} />
      </span>
    </button>
  );
}
