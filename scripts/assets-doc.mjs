// Erzeugt ASSETS.md aus docs/asset-sources.json (Herkunft aller Bilder).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(fs.readFileSync(path.join(root, 'docs/asset-sources.json'), 'utf8'));
const missing = new Set(src.missing ?? []);
const rows = Object.entries(src).filter(([k]) => k !== 'missing');
const byCat = {};
for (const [key, v] of rows) (byCat[key.split('/')[0]] ??= []).push([key.split('/')[1], v]);

let md = `# Herkunft der Bilder\n\nAlle Bilder sind offizielle Artworks/Icons von Nintendo (bzw. der jeweiligen Rechteinhaber) und wurden aus den\nWikis **Super Mario Wiki** (mariowiki.com), **SmashWiki** (ssbwiki.com), **Zelda Wiki** (zeldawiki.wiki) und
**Wikipedia** (en.wikipedia.org, inkl. Wikimedia Commons) über deren MediaWiki-API geladen.\nSie gehören ihren Rechteinhabern und werden hier ausschließlich für eine private, nicht-kommerzielle Spielrunde genutzt.\nFehlende Bilder werden in der App als Platzhalter angezeigt.\n\n`;
for (const [cat, list] of Object.entries(byCat)) {
  md += `## ${cat}\n\n| Feld | Quelle |\n|---|---|\n`;
  for (const [id, v] of list.sort()) md += `| ${id} | [${decodeURIComponent(v.file.split('/').pop())}](${v.file}) (${v.wiki}) |\n`;
  md += '\n';
}
if (missing.size) md += `## Fehlend (Platzhalter)\n\n${[...missing].sort().map((m) => `* ${m}`).join('\n')}\n`;
fs.writeFileSync(path.join(root, 'ASSETS.md'), md);
console.log(`ASSETS.md: ${rows.length} Bilder, ${missing.size} fehlend`);
