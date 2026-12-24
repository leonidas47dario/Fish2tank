/**
 * Spec 069: a standalone build of the 3D tank sandbox for review.
 * No PWA, no service worker, no environment defines: it reads no database.
 * `npm run demo:sandbox` -> dist-demo/, servable from any static host or path.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  base: './',
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist-demo', import.meta.url)),
    emptyOutDir: true,
  },
});
