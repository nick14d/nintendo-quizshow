import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === 'production';
const staticDir = isProd || process.env.SERVE_STATIC ? path.resolve(__dirname, '..', 'dist') : undefined;

const { http } = createApp({ port, staticDir, relaxedLimits: process.env.RELAXED_LIMITS === '1' });
http.listen(port, () => {
  console.log(`[letztes-herz] Server läuft auf http://localhost:${port}${staticDir ? ' (inkl. Frontend)' : ''}`);
});
