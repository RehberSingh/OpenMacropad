import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  base: process.env.BASE_URL || './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    open: true,
  },
});
