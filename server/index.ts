import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3000);
// Liegt ein gebautes Frontend (npm run build) vor, liefert der Server es mit aus.
const distDir = path.resolve(__dirname, '..', 'dist');
const staticDir = process.env.NO_STATIC ? undefined : fs.existsSync(path.join(distDir, 'index.html')) ? distDir : undefined;

const { http } = createApp({ port, staticDir, relaxedLimits: process.env.RELAXED_LIMITS === '1' });
http.listen(port, () => {
  console.log(`[letztes-herz] Server läuft auf http://localhost:${port}${staticDir ? ' (inkl. Frontend)' : ''}`);
});
