// Paints every terrain tile, shows them clipped to hexes for a quick look, and leaves
// the images on window.__tiles for scripts/render-tiles.mjs to save. Not part of the game build.
import { H, TILE_TERRAINS, TILE_VARIANTS, W, paintSand, paintTile } from './paint';
import { photoTile } from './photos';

const out: Record<string, string> = {};
const hexClip = 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)';
for (const t of TILE_TERRAINS)
  for (let v = 0; v < TILE_VARIANTS; v++) {
    const c = (await photoTile(t, v)) ?? paintTile(t, v);
    out[`${t}-${v}`] = c.toDataURL('image/webp', 0.86);
    c.style.cssText = `width:${W / 3}px;height:${H / 3}px;clip-path:${hexClip}`;
    c.title = `${t}-${v}`;
    document.body.appendChild(c);
  }
out.sand = paintSand().toDataURL('image/webp', 0.9);
(window as unknown as { __tiles: Record<string, string> }).__tiles = out;
const big = new URLSearchParams(location.search).get('big');
if (big) {
  document.body.innerHTML = '';
  const c = paintTile(big.split('-')[0] as never, Number(big.split('-')[1] ?? 0));
  c.style.clipPath = hexClip;
  document.body.appendChild(c);
}
