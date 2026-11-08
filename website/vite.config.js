import { defineConfig } from 'vite';

const desktop = Boolean(process.env.TAURI_ENV_PLATFORM);

export default defineConfig({
  clearScreen: !desktop,
  root: '.',
  base: process.env.BASE_URL || './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    strictPort: desktop,
    open: !desktop,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
});
