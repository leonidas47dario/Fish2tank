/**
 * Spec 069: a standalone build of the 3D tank sandbox for review.
 * No PWA, no service worker, no environment defines: it reads no database.
 * `npm run demo:sandbox` -> dist-demo/, servable from any static host or path.
 */
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

/**
 * The app's fonts are self-hosted at /fonts/ (public/), which only works at a
 * site root. The demo is served from any path, so it carries the font files
 * itself and points the stylesheet at them relatively. Only fonts: public/
 * also holds 46 MB of portraits the demo does not use.
 */
function relativeFonts(): Plugin {
  const dir = fileURLToPath(new URL('./public/fonts/', import.meta.url));
  return {
    name: 'demo-relative-fonts',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const f of readdirSync(dir)) {
        this.emitFile({ type: 'asset', fileName: `fonts/${f}`, source: readFileSync(dir + f) });
      }
      for (const out of Object.values(bundle)) {
        if (out.type === 'asset' && out.fileName.endsWith('.css') && typeof out.source === 'string') {
          out.source = out.source.replace(/url\((['"]?)\/fonts\//g, 'url($1../fonts/');
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  publicDir: false,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [react(), relativeFonts()],
  build: {
    outDir: fileURLToPath(new URL('./dist-demo', import.meta.url)),
    emptyOutDir: true,
  },
});
