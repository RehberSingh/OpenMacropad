// Builds the Hardware Downloads into public/downloads/ from the repository's
// models/ and pcb/ folders: a print-files zip and a parts list per module, the
// module PCB, the hub and everything together, with index.json for the info
// pane. Runs before `npm run dev` and `npm run build`; the output is not committed.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { counts, hubParts, moduleParts, parseJlcBom, printFiles, toCsv, PRINT } from './parts.mjs';
import { zip } from './zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO = join(here, '../../..');
const WEBSITE = join(REPO, 'website');
const SKIP = /(^|\/)(\.DS_Store|[^/]*\.kicad_prl|[^/]*-backups|fp-info-cache|__pycache__|\.gitignore)(\/|$)/;

const read = (path) => {
  const full = join(REPO, path);
  if (!existsSync(full)) throw new Error(`downloads: ${path} is missing`);
  return readFileSync(full);
};

/** Every file under a repository folder, as repository paths, sorted */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(join(REPO, dir)).sort()) {
    const path = `${dir}/${name}`;
    if (SKIP.test(path)) continue;
    if (statSync(join(REPO, path)).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function controlsText(rows) {
  const n = counts(rows);
  return [
    n.key && plural(n.key, 'key'),
    n.encoder && plural(n.encoder, 'encoder'),
    n.pot && plural(n.pot, 'pot'),
    n.fader && plural(n.fader, 'fader'),
  ].filter(Boolean).join(', ');
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** All the downloads as { path: Buffer } (paths under public/downloads/) and the index */
export function buildDownloads() {
  const catalog = JSON.parse(readFileSync(join(WEBSITE, 'public/studio/catalog.json'), 'utf8'));
  const smd = parseJlcBom(read('pcb/module/fab/Macropad_PCB_1-jlcpcb-bom.csv').toString('utf8'));
  const files = {};
  // Zips keep repository paths, which the parts lists' File column uses
  const entry = (path) => ({ name: path, data: read(path) });

  const pcbModule = walk('pcb/module');
  const pcbHub = walk('pcb/hub');
  const pcbReadme = { name: 'README (PCB).md', data: read('pcb/README.md') };
  const printReadme = { name: 'README (printing).md', data: read('models/README.md') };
  const hubCsv = toCsv(hubParts());

  files['OpenMacropad-module-PCB.zip'] = zip([
    pcbReadme,
    ...pcbModule.map((p) => ({ name: p.replace(/^pcb\/module\//, ''), data: read(p) })),
  ]);
  files['OpenMacropad-hub.zip'] = zip([
    { name: 'Hub parts list.csv', data: hubCsv },
    pcbReadme,
    ...PRINT.hub.map(entry),
    ...pcbHub.map(entry),
  ]);

  const modules = {};
  const partsCsvs = [];
  for (const { number, rows } of catalog.modules) {
    const name = `Macropad ${number}`;
    const what = controlsText(rows);
    const dir = `macropad-${number}`;
    const csv = toCsv(moduleParts(number, rows, smd));
    partsCsvs.push({ name: `parts/${name} parts list.csv`, data: csv });
    files[`${dir}/OpenMacropad-${dir}-parts.csv`] = Buffer.from(csv);
    files[`${dir}/OpenMacropad-${dir}-print-files.zip`] = zip([
      printReadme,
      { name: `${name} parts list.csv`, data: csv },
      ...printFiles(number, rows).map(entry),
    ]);
    const knobs = [
      counts(rows).key && 'keycaps',
      counts(rows).encoder && 'encoder knobs',
      counts(rows).pot && 'pot knobs',
      counts(rows).fader && 'fader handles',
    ].filter(Boolean);
    modules[number] = [
      {
        id: 'print',
        title: '3D print files',
        badge: 'STL · 3MF',
        description: `Base case, the ${name} faceplate${knobs.length ? `, ${knobs.join(', ')}` : ''} and the optional stand.${number > 5 ? ' This faceplate is made from the rows of the printed 1–5 and has not been test-printed yet.' : ''}`,
        format: 'ZIP',
        url: `downloads/${dir}/OpenMacropad-${dir}-print-files.zip`,
      },
      {
        id: 'parts',
        title: 'Parts list',
        badge: what,
        description: 'Every part with quantities: controls with the PCB footprints to fit, the SMD parts with LCSC numbers, magnets, inserts and screws.',
        format: 'CSV',
        url: `downloads/${dir}/OpenMacropad-${dir}-parts.csv`,
      },
      {
        id: 'pcb',
        title: 'Module PCB',
        badge: 'KiCad',
        description: 'KiCad project, schematic PDF, gerbers and drill files, BOM and JLCPCB assembly files. One board for every module.',
        format: 'ZIP',
        url: 'downloads/OpenMacropad-module-PCB.zip',
      },
      {
        id: 'hub',
        title: 'Pico hub',
        badge: 'One per system',
        description: 'The hub that connects the modules to your computer: its PCB, case and parts list.',
        format: 'ZIP',
        url: 'downloads/OpenMacropad-hub.zip',
      },
      {
        id: 'all',
        title: 'Everything',
        badge: 'All 16 modules',
        description: 'Print files for every module, both PCBs and every parts list in one zip.',
        format: 'ZIP',
        url: 'downloads/OpenMacropad-all-hardware.zip',
      },
    ];
  }

  files['OpenMacropad-all-hardware.zip'] = zip([
    printReadme,
    pcbReadme,
    ...partsCsvs,
    { name: 'parts/Hub parts list.csv', data: hubCsv },
    ...walk('models').filter((p) => p !== 'models/README.md').map(entry),
    ...walk('pcb').filter((p) => p !== 'pcb/README.md').map(entry),
  ]);

  const size = (url) => formatSize(files[url.replace(/^downloads\//, '')].length);
  for (const cards of Object.values(modules)) for (const card of cards) card.size = size(card.url);
  files['index.json'] = Buffer.from(`${JSON.stringify({ version: 1, modules }, null, 2)}\n`);
  return files;
}

/** Writes the downloads, leaving files that have not changed alone */
export function writeDownloads(out = join(WEBSITE, 'public/downloads')) {
  const files = buildDownloads();
  let written = 0;
  for (const [path, data] of Object.entries(files)) {
    const full = join(out, ...path.split('/'));
    if (existsSync(full) && readFileSync(full).equals(data)) continue;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, data);
    written++;
  }
  const total = Object.values(files).reduce((sum, data) => sum + data.length, 0);
  console.log(`[downloads] ${Object.keys(files).length} files, ${formatSize(total)} in ${relative(process.cwd(), out).split(sep).join('/') || '.'} (${written} updated)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeDownloads();
