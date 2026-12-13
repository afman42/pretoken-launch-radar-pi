import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync, statSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { parseSnapshot, buildRadar, dataScript } from './lib/model.ts';

const root = dirname(fileURLToPath(import.meta.url));
try {
  let input = '/input', output = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if ((args[i] !== '--input' && args[i] !== '--output') || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Usage: node main.ts [--input <file|directory>] [--output <directory>]');
    if (args[i] === '--input') input = args[++i]; else output = args[++i];
  }
  let inputPath = resolve(input);
  try { if (statSync(inputPath).isDirectory()) inputPath = join(inputPath, 'snapshot.json'); }
  catch { throw new Error(`Missing input: ${inputPath}`); }
  let raw: string;
  try { raw = readFileSync(inputPath, 'utf8'); } catch { throw new Error(`Cannot read input snapshot: ${inputPath}`); }
  const { board, data } = buildRadar(parseSnapshot(raw));
  const screenshots = join(root, 'screenshots');
  let images: string[];
  try { images = readdirSync(screenshots).filter(n => !n.startsWith('.')); }
  catch { throw new Error('At least 3 screenshots required in screenshots/'); }
  if (images.length < 3) throw new Error(`At least 3 screenshots required; found ${images.length}`);
  const out = resolve(output);
  if (out === root || root.startsWith(out + '/')) throw new Error('Output must be separate from the source repository');
  mkdirSync(out, { recursive: true });
  rmSync(join(out, 'dossier.json'), { force: true });
  for (const folder of ['dashboard', 'screenshots']) {
    rmSync(join(out, folder), { recursive: true, force: true });
    cpSync(join(root, folder), join(out, folder), { recursive: true, dereference: false });
  }
  writeFileSync(join(out, 'board.json'), JSON.stringify(board));
  writeFileSync(join(out, 'data.js'), dataScript(data));
  const dossier = buildDossier(out, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  // The dossier is the completion marker and is always written last.
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Launch Radar: ${board.rows.length} rows, ${data.watchlist_size} watchlist, ${data.early_size} early; dossier ready.`);
} catch (error) {
  console.error(`Launch Radar: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
