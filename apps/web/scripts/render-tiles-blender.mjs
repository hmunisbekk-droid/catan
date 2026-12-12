// Renders the six main terrain tiles with Blender (scripts/blender/tiles.py) to public/tiles.
// Run from the repository root: npm run tiles:blender  (set BLENDER to Blender's path if needed)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [process.env.BLENDER, '/Applications/Blender.app/Contents/MacOS/Blender', 'blender'].filter(Boolean);
const blender = candidates.find((c) => c === 'blender' || existsSync(c));
execFileSync(blender, ['-b', '-P', join(root, 'scripts/blender/tiles.py'), '--', join(root, 'public/tiles'), ...process.argv.slice(2)], { stdio: 'inherit' });
