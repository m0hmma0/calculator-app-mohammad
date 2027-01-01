import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const alias = {
  '@': fileURLToPath(new URL('./src', import.meta.url)),
  '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
};

/** The commit a build is made from, so an error report can be read against its source. */
function release(): string {
  try {
    const sha = execSync('git rev-parse --short=12 HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim() !== '';
    return dirty ? `${sha}+changes` : sha;
  } catch {
    return 'unknown';
  }
}

/** The old browsers' build leaves out what its one page never uses. */
const leaveOut = (): Plugin => ({
  name: 'old-remote-leave-out',
  enforce: 'pre',
  resolveId(source) {
    const stand = (name: string) => fileURLToPath(new URL(`./src/old/${name}`, import.meta.url));
    if (source === './firebase' || source === '@/auth/firebase') return stand('noAccount.ts');
    if (source.startsWith('./encodeWorker?')) return stand('noRecorder.ts');
    return null;
  },
});

// `preview` mode emits one self-contained HTML file so a phase can be published
// as an artifact and clicked through without any backend. `npm run build:preview`.
export default defineConfig(({ mode }) => {
  const singleFile = mode === 'preview';

  // `old` mode adds the remote control alone, for an iPad on software 12, to the
  // build already in the folder: one script and one stylesheet, loaded by index.html.
  if (mode === 'old') {
    return {
      plugins: [leaveOut(), react()],
      resolve: { alias },
      define: { __RELEASE__: JSON.stringify(release()) },
      publicDir: false as const,
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        sourcemap: true,
        target: 'ios12',
        cssTarget: 'ios12',
        cssCodeSplit: false,
        rolldownOptions: {
          input: fileURLToPath(new URL('./src/old/main.tsx', import.meta.url)),
          output: {
            format: 'iife' as const,
            entryFileNames: 'assets/old-remote.js',
            assetFileNames: 'assets/old-remote[extname]',
          },
        },
      },
    };
  }

  return {
    plugins: [react(), ...(singleFile ? [viteSingleFile()] : [])],
    resolve: { alias },
    define: { __RELEASE__: JSON.stringify(release()) },
    build: singleFile
      ? {
          outDir: 'dist-preview',
          emptyOutDir: true,
          cssCodeSplit: false,
          assetsInlineLimit: Infinity,
        }
      : { outDir: 'dist', emptyOutDir: true, sourcemap: true },
  };
});
