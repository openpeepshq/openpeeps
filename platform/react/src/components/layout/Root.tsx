import { useEffect } from 'react';
import type { ReactNode } from 'react';
import {
  Breadcrumbs,
  ContentHeader,
  FooterMobile,
  HeaderMobile,
  PlusButton,
  SideBar,
} from '../navigation';
import { Infos } from './Infos';
import { useNewPostModal } from '../post/post-form/NewPostModalContext';
import { useDefaultVisibility } from '../post/visibility';
import { useCurrentProfile } from './IdentityContext';
import { useRouter } from '../../contexts/router';
import { useOpenpeeps } from '../../contexts/openpeeps';

export interface RootLayoutProps {
  children?: ReactNode;
  /** Signed-in sidebar slots (desktop rail + mobile drawer). */
  sideBar?: {
    mainMenu?: () => ReactNode;
    profileMenu?: () => ReactNode;
  };
}

function MobileFooter() {
  const { openNewPost } = useNewPostModal();
  const visibility = useDefaultVisibility();
  const profile = useCurrentProfile();
  const { pathname } = useRouter();
  const { openpeepsApi } = useOpenpeeps();

  // Mirror Svelte FooterMobile: composing inside a group page pre-selects the
  // group so the new post lands in that group's context.
  const groupHandle = pathname.startsWith('/groups/@')
    ? (pathname.slice('/groups/@'.length).split('/')[0] ?? '')
    : '';
  const groupQuery = openpeepsApi.useGroupByHandle(groupHandle);
  const group = groupQuery.data;

  return (
    <FooterMobile
      onNewPost={
        profile
          ? () => {
              openNewPost(group ? { group } : { visibility });
            }
          : undefined
      }
    />
  );
}

/**
 * Translation of @openpeepshq/svelte/components/layout/Root.svelte. Provides the
 * top-level layout shell: on desktop, sidebar and main column sit in a row
 * inside the centered max-width band (`md:flex-row`); mobile header / footer,
 * plus button, and breadcrumbs / content header wrap `children`.
 */
export function RootLayout({ children, sideBar }: RootLayoutProps) {
  // Lock the document while the shell is mounted so the outer page can never
  // scroll — only the shell's inner scroll containers (sidebar, main, message
  // list) scroll. Without this, the document (100vh, large viewport) is taller
  // than the locked 100dvh shell, so scrolling over the sidebar/composer moved
  // the shell up and revealed blank space below it. Restored on unmount so
  // routes outside the shell (docs, auth, jam room) keep normal document scroll.
  useEffect(() => {
    const prev = {
      html: {
        overflow: document.documentElement.style.overflow,
        overscrollBehavior: document.documentElement.style.overscrollBehavior,
      },
      body: {
        overflow: document.body.style.overflow,
        overscrollBehavior: document.body.style.overscrollBehavior,
      },
    };
    // `overscroll-behavior: none` is part of the lock: CSS `overflow: hidden`
    // alone does not stop programmatic document scrolls (browser
    // scroll-restore, focus) nor wheel chaining from nested scrollers.
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    // A reload restores the document scroll position before React mounts,
    // which would leave the dvh shell shifted inside the 100vh document;
    // the locked document has no scroll of its own, so top is the only
    // correct resting position.
    window.scrollTo(0, 0);
    return () => {
      document.documentElement.style.overflow = prev.html.overflow;
      document.documentElement.style.overscrollBehavior =
        prev.html.overscrollBehavior;
      document.body.style.overflow = prev.body.overflow;
      document.body.style.overscrollBehavior = prev.body.overscrollBehavior;
    };
  }, []);
  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-grow flex-col">
        <div className="flex min-h-0 w-full flex-grow flex-col overflow-hidden">
          <div className="mx-auto flex min-h-0 w-full min-w-0 flex-grow flex-col md:max-w-[950px]">
            <div className="flex min-h-0 w-full min-w-0 flex-grow flex-col md:flex-row">
              {/* The row is exactly the shell's height and never scrolls, so the
                  rail anchors by stretching (no sticky needed) and only <main>
                  scrolls. overflow-x: clip (not hidden) so Firefox still
                  honors sticky for any nested sticky children. */}
              <aside className="bg-background w-70 hidden shrink-0 border-r md:flex">
                <div className="h-full w-full">
                  <SideBar
                    mainMenu={sideBar?.mainMenu?.()}
                    profileMenu={sideBar?.profileMenu?.()}
                  />
                </div>
              </aside>
              <div className="bg-background flex min-h-0 min-w-0 flex-1 flex-col border-r">
                <HeaderMobile sideBar={sideBar} />
                <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
                  <ContentHeader />
                  <Breadcrumbs />
                  <Infos />
                  {children}
                </main>
                <PlusButton />
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="bottom-0 w-full flex-grow-0 md:hidden">
        <MobileFooter />
      </div>
    </div>
  );
}
