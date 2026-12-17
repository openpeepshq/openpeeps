import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

const loadPluginDefaults = async (
  pluginsPath: string,
  packageJsonPath: string,
) => {
  vi.stubEnv('PLUGINS_PATH', pluginsPath);
  vi.stubEnv('ROOT_PACKAGE_JSON_PATH', packageJsonPath);
  const { defaultConfig } = await import('./core');
  return defaultConfig.plugins;
};

describe('default plugin paths', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  // Anchored to this file, so the expectation does not depend on the cwd.
  it('point at the repository root', async () => {
    expect(await loadPluginDefaults('', '')).toEqual({
      path: path.join(repoRoot, 'plugins'),
      rootPackageJsonPath: path.join(repoRoot, 'package.json'),
    });
  });

  it('give way to the environment variables', async () => {
    expect(
      await loadPluginDefaults('/apat/plugins', '/apat/package.json'),
    ).toEqual({
      path: '/apat/plugins',
      rootPackageJsonPath: '/apat/package.json',
    });
  });
});
