import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

const { readScale, savedScale, scaleLabel, scaleSteps, screenScale, stepScale } = await import('../src/scale');
const { FlatwhiteHomeCard } = await import('../src/home');
customElements.define('flatwhite-home-card', FlatwhiteHomeCard);

describe('Reading scale from the YAML', () => {
  test('a number, or a percentage; nothing set is left alone', () => {
    expect(readScale(undefined)).toBeUndefined();
    expect(readScale(null)).toBeUndefined();
    expect(readScale(0.8)).toBe(0.8);
    expect(readScale('0.75')).toBe(0.75);
    expect(readScale('80%')).toBe(0.8);
    expect(readScale(' 120% ')).toBe(1.2);
    expect(readScale(1)).toBe(1);
  });
  test('anything else says what it wants, with the path', () => {
    for (const bad of [0.4, 1.6, 80, 'big', '', true, NaN, {}]) {
      expect(() => readScale(bad)).toThrow('scale must be a number from 0.5 to 1.5 (1 is the normal size), or a percentage such as 80%');
    }
    expect(() => readScale(3, 'home.scale')).toThrow('home.scale must be a number');
  });
  test('what a device remembers is used when valid and ignored when not', () => {
    expect(savedScale('0.7')).toBe(0.7);
    expect(savedScale(undefined)).toBeUndefined();
    expect(savedScale('banana')).toBeUndefined();
    expect(savedScale('9')).toBeUndefined();
  });
});

describe('Stepping the size', () => {
  test('by a tenth, from 50% to 150%, and no further', () => {
    expect(scaleSteps()).toEqual([0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5]);
    expect(stepScale(1, -1)).toBe(0.9);
    expect(stepScale(0.9, 1)).toBe(1);
    expect(stepScale(0.5, -1)).toBe(0.5);
    expect(stepScale(1.5, 1)).toBe(1.5);
  });
  test('the card\'s own size is always one of the steps', () => {
    expect(stepScale(0.9, -1, 0.85)).toBe(0.85);
    expect(stepScale(0.85, -1, 0.85)).toBe(0.8);
    expect(stepScale(0.85, 1, 0.85)).toBe(0.9);
    expect(scaleLabel(0.85)).toBe('85%');
  });
});

describe('How large the screen draws an element', () => {
  const sized = (screen: number, own: number) => {
    const e = document.createElement('div');
    Object.defineProperty(e, 'offsetWidth', { value: own });
    e.getBoundingClientRect = () => ({ width: screen } as DOMRect);
    return e;
  };
  test('its width on screen over its own', () => {
    expect(screenScale(sized(140, 200))).toBe(0.7);
    expect(screenScale(sized(260, 200))).toBe(1.3);
    expect(screenScale(sized(200, 200))).toBe(1);
  });
  test('1 when there is nothing to measure', () => {
    expect(screenScale(sized(0, 200))).toBe(1);
    expect(screenScale(sized(100, 0))).toBe(1);
    expect(screenScale(document.createElement('div'))).toBe(1);
  });
});

describe('The home card at a smaller or larger size', () => {
  const hass = {
    states: {}, user: { name: 'Sam' }, locale: { language: 'en-IE' }, themes: { darkMode: false }, connection: { connected: true },
    callService: async () => undefined, callWS: async () => ({}),
  };
  const mount = (config: Record<string, unknown> = {}, saved?: Record<string, string>) => {
    if (saved) localStorage.setItem('flatwhite-home', JSON.stringify(saved));
    const card = document.createElement('flatwhite-home-card') as any;
    card.setConfig({ discover: false, ...config });
    document.body.append(card);
    card.hass = hass;
    const root = card.shadowRoot as ShadowRoot;
    const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('.size-button')];
    return {
      card, root, buttons,
      size: () => (root.querySelector('.home') as HTMLElement).style.getPropertyValue('--scale'),
      smaller: () => buttons()[0].click(),
      larger: () => buttons()[1].click(),
      stored: () => JSON.parse(localStorage.getItem('flatwhite-home') || '{}'),
    };
  };

  test('normal size unless asked', () => {
    const { size, buttons, stored } = mount();
    expect(size()).toBe('1');
    expect(buttons().map(b => b.getAttribute('aria-label'))).toEqual(['Smaller · now 100%', 'Larger · now 100%']);
    expect(stored().scale).toBeUndefined();
  });

  test('the buttons make everything a tenth smaller or larger on this device and remember it', () => {
    const first = mount();
    first.smaller();
    first.smaller();
    expect(first.size()).toBe('0.8');
    expect(first.buttons()[0].title).toBe('Smaller · now 80%');
    expect(first.stored().scale).toBe('0.8');
    first.larger();
    expect(first.size()).toBe('0.9');
    // Another visit to the dashboard on this device starts where it was left.
    document.body.replaceChildren();
    expect(mount().size()).toBe('0.9');
  });

  test('a button is off at the end of its range', () => {
    const { buttons, smaller, size } = mount({}, { scale: '0.6' });
    smaller();
    expect(size()).toBe('0.5');
    expect(buttons()[0].disabled).toBe(true);
    expect(buttons()[1].disabled).toBe(false);
    const big = mount({}, { scale: '1.5' });
    expect(big.buttons()[1].disabled).toBe(true);
  });

  test('scale in the YAML is the size for a device that has not chosen; its own choice wins, and returning to the YAML\'s forgets it', () => {
    const { size, smaller, larger, stored } = mount({ scale: 0.8 });
    expect(size()).toBe('0.8');
    smaller();
    expect(size()).toBe('0.7');
    expect(stored().scale).toBe('0.7');
    larger();
    expect(size()).toBe('0.8');
    expect(stored().scale).toBeUndefined();
    document.body.replaceChildren();
    expect(mount({ scale: '90%' }, { scale: '0.6' }).size()).toBe('0.6');
    document.body.replaceChildren();
    expect(mount({ scale: '90%' }, { scale: 'banana' }).size()).toBe('0.9');
  });

  test('a scale that makes no sense is reported when the dashboard loads', () => {
    const card = document.createElement('flatwhite-home-card') as any;
    expect(() => card.setConfig({ scale: 2 })).toThrow('scale must be a number from 0.5 to 1.5');
  });
});
