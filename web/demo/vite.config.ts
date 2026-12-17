import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/**
 * Version de démonstration, sans serveur : npm run build:demo → web/demo-dist.
 * Par défaut, données fictives. Avec DEMO_SNAPSHOT=<fichier>, instantané réel de Jarvi
 * (fichier gardé hors du dépôt, page à garder privée).
 */
const root = fileURLToPath(new URL('.', import.meta.url));
const snapshot = process.env.DEMO_SNAPSHOT;

export default defineConfig({
  root,
  base: './',
  publicDir: '../public',
  plugins: [react()],
  resolve: {
    alias: {
      '@demo-dataset': resolve(root, snapshot ? 'dataset-reel.ts' : 'dataset-fictif.ts'),
      '@demo-snapshot': snapshot ? resolve(snapshot) : resolve(root, 'snapshot.example.json'),
    },
  },
  // Le catalogue des champs (server/src/fields.ts) lit la configuration du serveur : valeurs factices dans le navigateur.
  define: { 'process.env': JSON.stringify({ DATABASE_URL: 'demo' }) },
  build: { outDir: '../demo-dist', emptyOutDir: true },
});
