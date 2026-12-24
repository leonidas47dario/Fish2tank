/**
 * One photo in, one swimmable model out - spec 069 (FR-X01).
 *
 * The three pure steps in order, with the options a person can change from the
 * sandbox (the box around the fish, a tap on it, and flipping head and tail).
 * Everything returned is plain data; `scene.ts` turns it into three.js.
 */
import { segment, type Point, type Rect, type RgbaImage, type Segmentation } from './segment';
import { silhouette, type Silhouette } from './silhouette';
import { inflate, type FishGeometry } from './fish-mesh';

export interface ModelOptions {
  rect?: Rect;
  seed?: Point;
  flip?: boolean;
  widthRatio?: number;
}

export interface FishModel {
  segmentation: Segmentation;
  silhouette: Silhouette;
  geometry: FishGeometry;
}

export function buildFishModel(image: RgbaImage, options: ModelOptions = {}): FishModel {
  const segmentation = segment(image, {
    ...(options.rect ? { rect: options.rect } : {}),
    ...(options.seed ? { seed: options.seed } : {}),
  });
  const sil = silhouette(segmentation.mask, { image, ...(options.flip ? { flip: true } : {}) });
  const geometry = inflate(sil, {
    imageWidth: image.width,
    imageHeight: image.height,
    ...(options.widthRatio ? { widthRatio: options.widthRatio } : {}),
  });
  return { segmentation, silhouette: sil, geometry };
}

/** Decode any image the browser can draw into RGBA, capped in size. */
export interface ReadImage {
  image: RgbaImage;
  canvas: HTMLCanvasElement;
  /** Decoded size over the file's own size: multiply a box in file pixels by this. */
  scale: number;
}

/** A box given in the photo file's own pixels, in the decoded image's pixels. */
export function scaleRect(rect: Rect, scale: number): Rect {
  return { x: rect.x * scale, y: rect.y * scale, w: rect.w * scale, h: rect.h * scale };
}

export async function readImage(src: Blob | string, maxSide = 900): Promise<ReadImage> {
  // Fetch to a blob first, so the pixels can be read back whatever origin
  // served the file (a canvas drawn from a cross-origin <img> is tainted).
  const blob = typeof src === 'string'
    ? await fetch(src).then((r) => {
      if (!r.ok) throw new Error('That photo could not be opened.');
      return r.blob();
    })
    : src;
  const el = new Image();
  const url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      el.onload = () => resolve();
      el.onerror = () => reject(new Error('That photo could not be opened.'));
      el.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
  const k = Math.min(1, maxSide / Math.max(el.naturalWidth, el.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(el.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(el.naturalHeight * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { image: { width: canvas.width, height: canvas.height, data: data.data }, canvas, scale: canvas.width / el.naturalWidth };
}
