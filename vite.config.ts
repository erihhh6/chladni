import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// pe GitHub Pages site-ul stă sub /<nume-repo>/, iar workflow-ul setează BASE_PATH
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
});
