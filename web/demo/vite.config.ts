import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/** Version de démonstration (données fictives, sans serveur) : npm run build:demo → web/demo-dist. */
const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  base: './',
  publicDir: '../public',
  plugins: [react()],
  // Le catalogue des champs (server/src/fields.ts) lit la configuration du serveur : valeurs factices dans le navigateur.
  define: { 'process.env': JSON.stringify({ DATABASE_URL: 'demo' }) },
  build: { outDir: '../demo-dist', emptyOutDir: true },
});
