import { defineConfig } from 'vite';

const desktop = Boolean(process.env.TAURI_ENV_PLATFORM);

export default defineConfig({
  clearScreen: !desktop,
  root: '.',
  base: process.env.BASE_URL || './',
  publicDir: 'public',
  // Desktop-only features are compiled out of the website build entirely
  define: {
    __DESKTOP_APP__: JSON.stringify(desktop),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The desktop app also has the pop-up a control shows (src/popup/)
    rollupOptions: desktop ? { input: { main: 'index.html', popup: 'popup.html' } } : undefined,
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
