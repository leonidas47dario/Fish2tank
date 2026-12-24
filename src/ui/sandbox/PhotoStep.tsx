/**
 * Turning one photo into one model, where the keeper can see and steer it -
 * spec 069 (FR-X01).
 *
 * Draw a box round the fish (optional, and the single biggest help to the
 * cut-out), see what was cut out, flip head and tail if the guess is wrong,
 * then add it to the tank. Every step shows its result before the next one,
 * because a silent bad cut-out would swim as a blob and look like a bug.
 */
import { useEffect, useRef, useState } from 'react';
import type { RgbaImage, Rect } from '@/sim3d/segment';
import { buildFishModel, type FishModel } from '@/sim3d/pipeline';

interface Props {
  image: RgbaImage;
  canvas: HTMLCanvasElement;
  /** A box to start from, such as a preset's. */
  initialRect?: Rect;
  onModel: (model: FishModel | null) => void;
}

export default function PhotoStep({ image, canvas, initialRect, onModel }: Props) {
  const view = useRef<HTMLCanvasElement>(null);
  const [rect, setRect] = useState<Rect | undefined>(initialRect);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [flip, setFlip] = useState(false);
  const [model, setModel] = useState<FishModel | null>(null);
  const [busy, setBusy] = useState(false);

  // Recompute whenever the box or the flip changes. Deferred a frame so
  // "Cutting out…" paints before the work blocks the thread.
  useEffect(() => {
    setBusy(true);
    const t = window.setTimeout(() => {
      const m = buildFishModel(image, { ...(rect ? { rect } : {}), flip });
      setModel(m);
      setBusy(false);
      onModel(m);
    }, 30);
    return () => window.clearTimeout(t);
    // onModel is a callback prop; re-running on its identity would loop.
  }, [image, rect, flip]);

  // Paint: the photo, the background dimmed, the box.
  useEffect(() => {
    const c = view.current;
    if (!c) return;
    c.width = image.width; c.height = image.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    if (model) {
      const { mask } = model.segmentation;
      const shade = ctx.createImageData(image.width, image.height);
      for (let y = 0; y < image.height; y++) {
        const my = Math.floor((y - mask.originY) / mask.scale);
        for (let x = 0; x < image.width; x++) {
          const mx = Math.floor((x - mask.originX) / mask.scale);
          const on = mx >= 0 && my >= 0 && mx < mask.width && my < mask.height && mask.data[my * mask.width + mx];
          shade.data[(y * image.width + x) * 4 + 3] = on ? 0 : 170;
        }
      }
      const tmp = document.createElement('canvas');
      tmp.width = image.width; tmp.height = image.height;
      tmp.getContext('2d')!.putImageData(shade, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    }
    if (rect) {
      ctx.strokeStyle = getComputedStyle(c).getPropertyValue('--color-primary') || 'currentColor';
      ctx.lineWidth = Math.max(2, image.width / 240);
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    }
  }, [image, canvas, model, rect]);

  const toImage = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return {
      x: Math.min(image.width, Math.max(0, ((e.clientX - r.left) / r.width) * image.width)),
      y: Math.min(image.height, Math.max(0, ((e.clientY - r.top) / r.height) * image.height)),
    };
  };

  const head = model?.silhouette;
  const shownHead = head ? (flip ? (head.headGuess === 'right' ? 'left' : 'right') : head.headGuess) : undefined;

  return (
    <div className="stack sandbox-photo">
      <canvas
        ref={view}
        className="sandbox-photo__canvas"
        aria-label="The photo. Drag a box around the fish to help the cut-out."
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); setDrag(toImage(e)); }}
        onPointerMove={(e) => {
          if (!drag) return;
          const p = toImage(e);
          const live = { x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) };
          const c = view.current!.getContext('2d')!;
          c.drawImage(canvas, 0, 0);
          c.setLineDash([8, 6]);
          c.strokeRect(live.x, live.y, live.w, live.h);
        }}
        onPointerUp={(e) => {
          if (!drag) return;
          const p = toImage(e);
          const box = { x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) };
          setDrag(null);
          if (box.w > 16 && box.h > 16) setRect(box);
        }}
      />
      <p className="muted small">
        {busy ? 'Cutting out…' : 'Drag a box around the fish for a cleaner cut-out. The dimmed part is left behind.'}
      </p>
      {model?.segmentation.confidence === 'low' && (
        <p className="sandbox-warn small" role="status">⚠ {model.segmentation.reason}</p>
      )}
      {head && (
        <div className="sandbox-row">
          <span className="small">
            Head on the {shownHead}{flip ? ' (you flipped it)' : head.headConfident ? ' (from the eye and the tail)' : ' (a guess)'}
          </span>
          <button type="button" className="chip" onClick={() => setFlip((f) => !f)}>Flip head and tail</button>
          {rect && <button type="button" className="chip" onClick={() => setRect(undefined)}>Clear box</button>}
        </div>
      )}
    </div>
  );
}
