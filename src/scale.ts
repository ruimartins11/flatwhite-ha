/**
 * The size of the whole page. `scale: 0.8` in the card's YAML draws everything 20% smaller (a 12" wall tablet
 * shows more at a time); the size buttons in the rail do the same for one device and are remembered there.
 */
export const SCALE_MIN = 0.5;
export const SCALE_MAX = 1.5;

/** `scale` from the YAML: a number, or a percentage such as `80%`. `undefined` when it isn't set. */
export function readScale(value: unknown, path = 'scale'): number | undefined {
  if (value == null) return undefined;
  const text = typeof value === 'string' ? value.trim() : '';
  const n = /^\d+(\.\d+)?%$/.test(text) ? parseFloat(text) / 100 : /^\d*\.?\d+$/.test(text) ? Number(text) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < SCALE_MIN || n > SCALE_MAX) {
    throw new Error(`${path} must be a number from ${SCALE_MIN} to ${SCALE_MAX} (1 is the normal size), or a percentage such as 80%`);
  }
  return Math.round(n * 100) / 100;
}

/** The size a device remembers (it is stored as text), or `undefined` when there is none to use. */
export function savedScale(value: unknown): number | undefined {
  try { return readScale(value); } catch { return undefined; }
}

/** What the buttons step through: every tenth, plus the card's own `scale` so it can always be gone back to. */
export function scaleSteps(base = 1): number[] {
  const steps = new Set([base]);
  for (let n = Math.round(SCALE_MIN * 10); n <= Math.round(SCALE_MAX * 10); n++) steps.add(n / 10);
  return [...steps].sort((a, b) => a - b);
}

/** One step larger (`1`) or smaller (`-1`) than `current`; `current` itself when it is already the last. */
export function stepScale(current: number, direction: 1 | -1, base = 1): number {
  const steps = scaleSteps(base);
  const next = direction > 0 ? steps.find(s => s > current + 1e-6) : steps.reverse().find(s => s < current - 1e-6);
  return next ?? current;
}

export const scaleLabel = (scale: number) => `${Math.round(scale * 100)}%`;

/**
 * How large the screen draws `el` compared with its own pixels: 1 normally, below 1 while the page is scaled
 * down. Pointer positions and `getBoundingClientRect` are in screen pixels, but `offsetWidth`, `scrollLeft` and
 * the lengths set on `style` are in the element's own, so a distance measured on screen is divided by this
 * before it is used as one of those.
 */
export function screenScale(el: HTMLElement, rect?: DOMRect): number {
  const own = el.offsetWidth;
  const k = own ? (rect ?? el.getBoundingClientRect()).width / own : 1;
  return k > 0 ? k : 1;
}
