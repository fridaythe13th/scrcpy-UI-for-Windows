import { build } from 'esbuild';
import fs from 'node:fs';

fs.rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, logLevel: 'warning', legalComments: 'none' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.js'], outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/preload.js'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer/app.js'], outfile: 'dist/renderer/app.js', platform: 'browser', format: 'esm', minify: true }),
]);
for (const f of ['index.html', 'popout.html', 'style.css']) fs.copyFileSync(`src/renderer/${f}`, `dist/renderer/${f}`);
