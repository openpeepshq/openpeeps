const JAM_ROOM_PATH_RE = /^\/events\/[^/]+\/jam\/?$/;

let deferred = false;
let blockers = 0;

/** Remember a reload that must wait until it is no longer blocked. */
export const deferPageReload = (): void => {
  deferred = true;
};

/** Live jam route. A reload here drops the in-memory LiveKit session. */
export const isJamRoomPath = (pathname: string): boolean =>
  JAM_ROOM_PATH_RE.test(pathname);

export const inJamRoom = (): boolean =>
  typeof window !== 'undefined' && isJamRoomPath(window.location.pathname);

/** Hold back page reloads until the returned release function is called. */
export const blockPageReload = (): (() => void) => {
  blockers += 1;
  return () => {
    blockers -= 1;
  };
};

export const isPageReloadBlocked = (): boolean => blockers > 0 || inJamRoom();

/**
 * Reload immediately, or remember it until reloads are no longer blocked.
 * Returns whether a reload was started.
 */
export const requestPageReload = (
  reload: () => void,
  isBlocked: () => boolean = isPageReloadBlocked,
): boolean => {
  if (isBlocked()) {
    deferred = true;
    return false;
  }
  deferred = false;
  reload();
  return true;
};

/** Apply a reload that was skipped because it was blocked. */
export const flushDeferredPageReload = (
  reload: () => void,
  isBlocked: () => boolean = isPageReloadBlocked,
): boolean => {
  if (!deferred || isBlocked()) return false;
  deferred = false;
  reload();
  return true;
};
