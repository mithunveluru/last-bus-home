import { animate, easeOut, linear } from './motion.ts';

const BLOOM_MS = 1100;
/** Width of the soft front edge of a bloom, as a share of its final radius. */
const BLOOM_EDGE = 0.25;
/** Below about 24 frames a second, blending costs more smoothness than it adds. */
const SLOW_MS = 42;
/** While drawing directly, how fast the page forgets that it was slow and tries again. */
const FORGET = 0.985;

export type Change =
  /** Spread outwards from a cell: a new pin. */
  | { kind: 'bloom'; x: number; y: number }
  /** Melt from the old picture to the new one. */
  | { kind: 'blend'; ms: number; steady: boolean };

function layer(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d canvas');
  return context;
}

export interface Painter {
  canvas: HTMLCanvasElement;
  paint(pixels: Uint8ClampedArray<ArrayBuffer>, change: Change): void;
}

/** Moves the reach picture from one state to the next without jumps, even when interrupted. */
export function createPainter(
  width: number,
  height: number,
  onMoving: (moving: boolean) => void,
): Painter {
  const shown = layer(width, height);
  const before = layer(width, height);
  const after = layer(width, height);
  const mask = layer(width, height);
  /** Running average of the time between animation frames. */
  let pace = 0;
  let stop: () => void = () => undefined;

  const put = (context: CanvasRenderingContext2D, from: CanvasRenderingContext2D, alpha: number, how: GlobalCompositeOperation) => {
    context.globalCompositeOperation = how;
    context.globalAlpha = alpha;
    context.drawImage(from.canvas, 0, 0);
  };

  function blend(t: number) {
    // Adding the two weighted pictures keeps ground that is in both at a constant strength.
    put(shown, before, 1 - t, 'copy');
    put(shown, after, t, 'lighter');
  }

  function bloom(t: number, x: number, y: number) {
    const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const edge = reach * BLOOM_EDGE;
    const radius = t * (reach + edge);
    put(mask, after, 1, 'copy');
    const front = mask.createRadialGradient(x, y, Math.max(0, radius - edge), x, y, radius + 0.01);
    front.addColorStop(0, '#000');
    front.addColorStop(1, 'transparent');
    mask.globalCompositeOperation = 'destination-in';
    mask.fillStyle = front;
    mask.fillRect(0, 0, width, height);
    put(shown, before, Math.max(0, 1 - t * 2), 'copy');
    put(shown, mask, 1, 'lighter');
  }

  return {
    canvas: shown.canvas,
    paint(pixels, change) {
      stop();
      put(before, shown, 1, 'copy');
      after.putImageData(new ImageData(pixels, width, height), 0, 0);
      onMoving(true);
      let last: number | undefined;
      const draw = (t: number) => {
        const now = performance.now();
        if (last !== undefined) pace += (now - last - pace) * 0.35;
        last = now;
        // Give up on a movement that turns out to be too much for this device.
        if (t < 1 && pace > SLOW_MS) {
          stop();
          t = 1;
        }
        if (t === 1) put(shown, after, 1, 'copy');
        else if (change.kind === 'bloom') bloom(t, change.x, change.y);
        else blend(t);
        if (t === 1) onMoving(false);
      };
      if (pace > SLOW_MS) {
        pace *= FORGET;
        draw(1);
      } else if (change.kind === 'bloom') stop = animate(BLOOM_MS, easeOut, draw);
      else stop = animate(change.ms, change.steady ? linear : easeOut, draw);
    },
  };
}
