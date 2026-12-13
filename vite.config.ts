import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function offlineApp(): Plugin {
  return {
    name: 'notes-offline-app',
    apply: 'build',
    async writeBundle({ dir }) {
      const output = resolve(dir ?? 'dist');
      const html = await readFile(join(output, 'index.html'), 'utf8');
      const worker = await readFile(new URL('./src/service-worker.js', import.meta.url), 'utf8');
      const assets = (await readdir(join(output, 'assets'))).sort().map(name => '/assets/' + name);
      const icons = (await readdir(join(output, 'icons'))).sort().map(name => '/icons/' + name);
      const files = ['/manifest.webmanifest', ...icons, ...assets];
      const hash = createHash('sha256').update(worker.replace(/\r\n/g, '\n')).update(html.replace(/\r\n/g, '\n'));
      for (const path of files) {
        const content = await readFile(join(output, path));
        hash.update(path).update(path.endsWith('.webmanifest') ? content.toString('utf8').replace(/\r\n/g, '\n') : content);
      }
      const cacheName = 'notes-app-' + hash.digest('hex').slice(0, 20);
      await writeFile(join(output, 'service-worker.js'),
        `const cacheName = ${JSON.stringify(cacheName)};\nconst appFiles = ${JSON.stringify(['/', ...files])};\n` +
        worker.replace(/\r\n/g, '\n'));
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineApp()],
  // The browser variant uses document.createElement, unavailable in the search worker.
  resolve: { alias: {
    'decode-named-character-reference': fileURLToPath(import.meta.resolve('decode-named-character-reference')),
  } },
});
