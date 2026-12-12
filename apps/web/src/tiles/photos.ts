// Photo tiles: terrains drawn from pictures in tile-photos/ instead of being painted.
// Each variant is a hex-shaped crop of the photo: the rows from y0 to y1 (fractions of
// the photo's height) and, across, a strip starting at x (a fraction of its width).
import { H, W, type TileTerrain } from './paint';

export const PHOTOS: Partial<Record<TileTerrain, { file: string; y0: number; y1: number; xs: [number, number]; mirror?: boolean }>> = {
  mountains: { file: 'mountains.png', y0: 0, y1: 1, xs: [0.04, 0.5] },
  hills: { file: 'hills.png', y0: 0.3, y1: 1, xs: [0.04, 0.4] },
  fields: { file: 'fields.webp', y0: 0.38, y1: 1, xs: [0.08, 0.55] },
  forest: { file: 'forest.webp', y0: 0.2, y1: 0.97, xs: [0.42, 0.55] },
  pasture: { file: 'pasture.webp', y0: 0.22, y1: 1, xs: [0.02, 0.45] },
};

const load = (src: string) =>
  new Promise<HTMLImageElement>((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(`Could not load ${src}`));
    img.src = src;
  });

/** Crops one variant of a photo tile onto a new W x H canvas. */
export async function photoTile(t: TileTerrain, variant: number): Promise<HTMLCanvasElement | null> {
  const p = PHOTOS[t];
  if (!p) return null;
  const img = await load(`/tile-photos/${p.file}`);
  const sh = (p.y1 - p.y0) * img.height;
  const sw = Math.min(img.width, (sh * W) / H);
  const sx = Math.min(img.width - sw, p.xs[variant] * img.width);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  // A touch more contrast and colour so photos sit well beside each other on the board.
  g.filter = 'saturate(1.12) contrast(1.06)';
  if (variant === 1) {
    g.translate(W, 0);
    g.scale(-1, 1);
  }
  g.drawImage(img, sx, p.y0 * img.height, sw, sh, 0, 0, W, H);
  return c;
}
