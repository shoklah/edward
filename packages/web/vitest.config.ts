import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { searchForWorkspaceRoot } from 'vite';
import { defineConfig, mergeConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import viteConfig from './vite.config.ts';

// The web package's tests, in Playwright's chromium: `stories` runs every story as a test (its play function is the
// interaction test), `unit` the `*.test.tsx` files (hooks). The e2e folder is Playwright's own, run by `playwright test`.
export default mergeConfig(
  viteConfig,
  defineConfig({
    // Vite's default (the workspace root) plus the real folder of the root's node_modules, so a checkout whose
    // node_modules is a link to another one (the failing-test check's temp copy) can still serve the test setup files.
    server: {
      fs: {
        allow: [
          searchForWorkspaceRoot(process.cwd()),
          realpathSync(fileURLToPath(new URL('../../node_modules', import.meta.url))),
        ],
      },
      // No test reaches a dashboard: a frame's page, which `mockApi` can't stub, is a 404 here, not the proxy's.
      proxy: { '/api': { bypass: () => false } },
    },
    test: {
      name: 'web',
      // One file at a time: the files share the browser's main thread, and a file drawing water or a bend (in software,
      // on CI) holds up another's frames until its timed motion fails.
      fileParallelism: false,
      browser: {
        enabled: true,
        headless: true,
        // Under reduced motion, so a test sees the final state at once; one about motion turns it on (`motionOn`).
        provider: playwright({ contextOptions: { reducedMotion: 'reduce' } }),
        instances: [{ browser: 'chromium' }],
      },
      projects: [
        // An absolute configDir, since the root config runs this project from the repo root.
        { plugins: [storybookTest({ configDir: fileURLToPath(new URL('.storybook', import.meta.url)) })], test: { name: 'stories' } },
        { test: { name: 'unit', include: ['src/**/*.test.{ts,tsx}'] } },
      ],
    },
  }),
);
