import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** Short git commit hash of the build, or '' when git is not available (e.g. a source zip). */
function commitHash(): string {
  // Vercel builds may not have the .git folder; it passes the commit in the environment
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

export default defineConfig({
  // Build time (ISO, UTC) and commit for the "Last updated" stamp in the menu. In dev this is the
  // dev server start time.
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __BUILD_HASH__: JSON.stringify(commitHash()),
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
