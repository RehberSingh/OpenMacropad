// Builds every STM32 module preset and the Pico hub (Release) and copies the
// images into src-tauri/resources/firmware with a manifest, so the release
// desktop app can flash without a toolchain. Runs before `tauri build`.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const firmware = join(here, '../../firmware');
const out = join(here, '../src-tauri/resources/firmware');
const presets = ['keys16', 'keys12_enc4', 'keys12_pot4', 'keys8_fader1_enc4', 'enc4_fader3', 'keys8_pot4_enc4'];

const naturalKey = (text) => text.split(/(\d+)/).map((part, i) => (i % 2 ? part.padStart(8, '0') : part)).join('');
const subdirs = (dir) => (existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)).filter((p) => statSync(p).isDirectory()) : []);

// Same search as the app (src-tauri/src/device/images.rs): ~/.pico-sdk, Homebrew, then PATH
function toolPath() {
  const sdk = join(homedir(), '.pico-sdk');
  const newest = (dirs, exe) => dirs.filter((d) => existsSync(join(d, exe)) || existsSync(join(d, `${exe}.exe`)))
    .sort((a, b) => naturalKey(a).localeCompare(naturalKey(b))).at(-1);
  const found = [
    newest(subdirs(join(sdk, 'cmake')).flatMap((d) => [join(d, 'CMake.app/Contents/bin'), join(d, 'bin')]), 'cmake'),
    newest(subdirs(join(sdk, 'ninja')), 'ninja'),
    newest(subdirs(join(sdk, 'toolchain')).map((d) => join(d, 'bin')), 'arm-none-eabi-gcc'),
  ].filter(Boolean);
  return [...found, '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(delimiter);
}

const env = { ...process.env, PATH: toolPath() };
const cmake = (cwd, ...args) => {
  console.log(`$ cmake ${args.join(' ')}   (${cwd.replace(firmware, 'firmware')})`);
  execFileSync('cmake', args, { cwd, env, stdio: 'inherit' });
};

const version = readFileSync(join(firmware, 'VERSION'), 'utf8').trim();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '.gitkeep'), '');

const manifest = { version, modules: {}, hub: null };
for (const preset of presets) {
  const stm32 = join(firmware, 'stm32');
  cmake(stm32, '--preset', preset);
  cmake(stm32, '--build', '--preset', `${preset}-release`);
  const name = `macropad_${preset}_v${version}.bin`;
  copyFileSync(join(stm32, 'build', preset, 'Release', name), join(out, name));
  manifest.modules[preset] = name;
}
const pico = join(firmware, 'pico');
cmake(pico, '--preset', 'hub-release');
cmake(pico, '--build', '--preset', 'hub-release');
const hub = `macropad_hub_v${version}.uf2`;
copyFileSync(join(pico, 'build', 'hub-release', hub), join(out, hub));
manifest.hub = hub;

writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Firmware v${version}: ${presets.length} module images and the hub in ${out}`);
