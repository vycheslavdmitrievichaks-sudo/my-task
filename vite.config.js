import { defineConfig } from 'vite';
import { copyFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export default defineConfig({
  base: '/my-task/',
  plugins: [{
    name: 'copy-pwa-files',
    closeBundle() {
      writeFileSync(resolve('dist', 'version.json'), JSON.stringify({ version: process.env.GITHUB_SHA || 'local' }));
      for (const file of ['manifest.webmanifest', 'sw.js', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
        copyFileSync(resolve(file), resolve('dist', file));
      }
    },
  }],
});
