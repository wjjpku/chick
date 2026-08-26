import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDirectory = path.join(projectRoot, 'static-dist');

export default defineConfig({
  root: path.join(projectRoot, 'static'),
  // This repository is deployed as the dedicated chick.pkusms.com site, so
  // every game asset lives at the domain root rather than under /game/.
  base: '/',
  publicDir: false,
  plugins: [
    react(),
    {
      name: 'copy-game-stickers',
      closeBundle() {
        mkdirSync(outputDirectory, { recursive: true });
        cpSync(path.join(projectRoot, 'public/stickers'), path.join(outputDirectory, 'stickers'), {
          recursive: true,
        });
        cpSync(path.join(projectRoot, 'public/game-cover.webp'), path.join(outputDirectory, 'cover.webp'));
        cpSync(path.join(projectRoot, 'public/game-background.webp'), path.join(outputDirectory, 'game-background.webp'));
        cpSync(path.join(projectRoot, 'public/initial-chicken.webp'), path.join(outputDirectory, 'initial-chicken.webp'));
      },
    },
  ],
  resolve: {
    alias: { '@': projectRoot },
  },
  build: {
    outDir: outputDirectory,
    emptyOutDir: true,
  },
});
