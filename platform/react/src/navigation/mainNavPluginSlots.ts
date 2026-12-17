/**
 * Plugin slots in the sidebar's main menu.
 *
 * `main` names the sidebar seam these belong to: `SideBar` already takes
 * `mainMenu` and `profileMenu`, so a later `plugins.navigation.profile.*`
 * family can be added without renaming a published slot.
 *
 * A component in `replace` takes over the core link list only. The admin
 * section and Log out keep rendering under it — they are the host's escape
 * hatches (reaching /admin/plugins to disable a misbehaving plugin, and
 * signing out, which exists nowhere else in the web UI).
 */
export const MAIN_NAV_PLUGIN_SLOTS = {
  replace: 'plugins.navigation.main.replace',
  top: 'plugins.navigation.main.top',
  beforeSettings: 'plugins.navigation.main.beforeSettings',
  afterSettings: 'plugins.navigation.main.afterSettings',
} as const;

/** Props every `plugins.navigation.main.*` component receives. */
export type MainNavPluginSlotProps = {
  /** SPA navigation that also closes the mobile drawer. */
  navigate: (path: string) => void;
  /** Current pathname, so a replacement can mark its own active item. */
  currentPath: string;
};
