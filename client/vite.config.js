import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // In development, Vite passes /api requests on to Express (spec §11). The browser sees one
  // origin, just as in production, so CORS never needs setting up.
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
