import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative base so the build works under any GitHub Pages path (e.g. /chess/).
  base: './',
  // The Firebase chunk (~570 kB) only loads when someone opens the Online tab.
  build: { chunkSizeWarningLimit: 650 },
});
