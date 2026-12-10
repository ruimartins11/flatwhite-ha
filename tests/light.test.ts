import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/', width: 400, height: 800 });
afterAll(() => GlobalRegistrator.unregister());

/** Pretend to be a phone (no hover) or a Mac (hover + fine pointer). */
function device(hover: boolean) {
  window.matchMedia = ((q: string) => ({ matches: hover && /hover: hover/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as any;
}
/** Run queued animation frames now; returns how many ran. */
let frames = new Map<number, FrameRequestCallback>(), nextId = 0;
function fakeFrames() {
  frames = new Map();
  window.requestAnimationFrame = ((f: FrameRequestCallback) => { frames.set(++nextId, f); return nextId; }) as any;
  window.cancelAnimationFrame = ((id: number) => { frames.delete(id); }) as any;
}
function flush() { const run = [...frames.values()]; frames = new Map(); run.forEach(f => f(performance.now())); return run.length; }

const { Lighting, SETTLE_MS } = await import('../src/light');

describe('Lighting on a touch screen', () => {
  let host: HTMLElement, panel: HTMLElement, light: InstanceType<typeof Lighting>;
  beforeEach(() => {
    fakeFrames();
    device(false);
    host = document.createElement('div');
    panel = document.createElement('div');
    host.append(panel);
    document.body.append(host);
    light = new Lighting(host);
    light.setPanels([panel]);
    while (flush()) { /* settle the first paint */ }
  });
  afterEach(() => { light.destroy(); document.body.replaceChildren(); });

  const tap = (type: string, x = 100, y = 300) => {
    const e = new MouseEvent('click', { bubbles: true, clientX: x, clientY: y });
    Object.defineProperty(e, 'pointerType', { value: type });
    panel.dispatchEvent(e);
  };

  test('a scroll writes nothing until it settles, then re-measures once', async () => {
    panel.style.setProperty('--py', 'before');
    for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('scroll'));
    expect(flush()).toBe(0);
    expect(panel.style.getPropertyValue('--py')).toBe('before');
    await new Promise(r => setTimeout(r, SETTLE_MS + 30));
    expect(flush()).toBe(1);
    expect(panel.style.getPropertyValue('--py')).not.toBe('before');
  });

  test('scrollend settles at once', () => {
    document.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(new Event('scrollend'));
    expect(flush()).toBe(1);
  });

  test('the touch that starts a scroll does not light the lamp; a tap does', () => {
    panel.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 100, clientY: 300 } as any));
    expect(flush()).toBe(0);
    tap('touch');
    expect(flush()).toBe(1);
  });

  test('a scroll stops the lamp drifting', () => {
    tap('touch');
    expect(flush()).toBe(1);
    document.dispatchEvent(new Event('scroll'));
    expect(flush()).toBe(0);
  });

  test('mouse and keyboard clicks are not fingertips', () => {
    tap('mouse');
    tap('touch', 0, 0);
    expect(flush()).toBe(0);
  });
});

describe('Lighting with a mouse', () => {
  test('keeps up with the page while it scrolls', () => {
    fakeFrames();
    device(true);
    const host = document.createElement('div');
    document.body.append(host);
    const light = new Lighting(host);
    light.setPanels([host]);
    while (flush()) { /* first paint */ }
    document.dispatchEvent(new Event('scroll'));
    expect(flush()).toBe(1);
    light.destroy();
  });

  test('on a page drawn at half size the highlight lands in the panel\'s own pixels', () => {
    fakeFrames();
    device(true);
    const host = document.createElement('div'), panel = document.createElement('div');
    host.append(panel);
    document.body.append(host);
    // On screen the panel is 100 wide and starts at 40,60; in its own pixels it is 200 wide.
    panel.getBoundingClientRect = () => ({ left: 40, top: 60, right: 140, bottom: 110, width: 100, height: 50, x: 40, y: 60 } as DOMRect);
    Object.defineProperty(panel, 'offsetWidth', { value: 200 });
    const light = new Lighting(host);
    light.setPanels([panel]);
    while (flush()) { /* first paint */ }
    // The light follows the pointer, 120px above it.
    const move = new MouseEvent('pointermove', { bubbles: true, clientX: 90, clientY: 220 });
    Object.defineProperty(move, 'pointerType', { value: 'mouse' });
    host.dispatchEvent(move);
    for (let i = 0; i < 120; i++) flush();
    // The light stops within a pixel of where it is headed: the pointer is at 90,220 on screen, so the light at 90,100.
    expect(parseFloat(panel.style.getPropertyValue('--px'))).toBeCloseTo(100, -0.5);
    expect(parseFloat(panel.style.getPropertyValue('--py'))).toBeCloseTo(80, -0.5);
    light.destroy();
  });
});
