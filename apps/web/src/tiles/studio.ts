// Paints the terrain tiles that Blender doesn't render (see scripts/blender/tiles.py) and the
// beach sand, shows them clipped to hexes for a quick look, and leaves the images on
// window.__tiles for scripts/render-tiles.mjs to save. Not part of the game build.
import { TILE_VARIANTS, paintSand, paintTile, type TileTerrain } from './paint';

/** Painted here; the six main terrains come from Blender (npm run tiles:blender). */
const PAINTED: TileTerrain[] = ['gold', 'fog', 'village'];
const hexClip = 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)';

const out: Record<string, string> = {};
for (const t of PAINTED)
  for (let v = 0; v < TILE_VARIANTS; v++) {
    const c = paintTile(t, v);
    out[`${t}-${v}`] = c.toDataURL('image/webp', 0.86);
    c.style.cssText = `width:138px;height:160px;clip-path:${hexClip}`;
    c.title = `${t}-${v}`;
    document.body.appendChild(c);
  }
out.sand = paintSand().toDataURL('image/webp', 0.9);
(window as unknown as { __tiles: Record<string, string> }).__tiles = out;
