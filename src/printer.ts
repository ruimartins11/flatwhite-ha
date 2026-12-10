import { el, icon, connected, emitError, moreInfo, setChildren, setText, type Hass, type Entity } from './types';
import css from './printer.css' with { type: 'text' };
import glass from './glass.css' with { type: 'text' };
import { photo as photoUrl, bindPhoto } from './photos';
import { readEntities, resolveEntities, type EntityMap } from './entities';

/**
 * 3D printer card, written for Bambu Lab printers (ha-bambulab integration):
 * what's printing, progress and time left, nozzle and bed temperatures,
 * the AMS filament slots, the chamber light and the camera.
 *
 * Bambu names every entity after the printer, so its prefix (e.g. "p1s_01p00a3b0800406") finds them
 * all. `entities` points any of them somewhere else, which is also how another printer's integration
 * (Moonraker, OctoPrint, PrusaLink …) is used: map the status, progress and temperatures it has and
 * leave the rest out. A status in that integration's own words is understood (see `printState`).
 */
const PRINTER = {
  status: ['sensor', 'print_status'], stage: ['sensor', 'current_stage'], task: ['sensor', 'task_name'], progress: ['sensor', 'print_progress'],
  layer: ['sensor', 'current_layer'], layers: ['sensor', 'total_layer_count'], end_time: ['sensor', 'end_time'], remaining: ['sensor', 'remaining_time'],
  name: ['sensor', 'printer_name'], nozzle: ['sensor', 'nozzle_temperature'], nozzle_target: ['sensor', 'nozzle_target_temperature'],
  bed: ['sensor', 'bed_temperature'], bed_target: ['sensor', 'bed_target_temperature'],
  tray_1: ['sensor', 'ams_1_tray_1'], tray_2: ['sensor', 'ams_1_tray_2'], tray_3: ['sensor', 'ams_1_tray_3'], tray_4: ['sensor', 'ams_1_tray_4'],
  external_spool: ['sensor', 'externalspool_external_spool'],
  online: ['binary_sensor', 'online'], errors: ['binary_sensor', 'hms_errors'], print_error: ['binary_sensor', 'print_error'],
  light: ['light', 'chamber_light'], camera: ['camera', 'camera'], cover: ['image', 'cover_image'],
  pause: ['button', 'pause_printing'], resume: ['button', 'resume_printing'], stop: ['button', 'stop_printing'],
} as const;
export type PrinterKey = keyof typeof PRINTER;
export const PRINTER_KEYS = Object.keys(PRINTER) as PrinterKey[];

export interface PrinterConfig {
  type?: string;
  /** Entity prefix: "p1s_xxx" for sensor.p1s_xxx_print_status etc. */
  prefix?: string;
  name?: string;
  entities?: EntityMap<PrinterKey>;
}
/** Entity ids by key for this printer. */
export function printerIds(config?: PrinterConfig): EntityMap<PrinterKey> { return resolveEntities(PRINTER, config?.prefix, config?.entities); }
/** Checks the dashboard card's `printer:` setting. `partial` lets the printer itself be left out, for a block that adjusts the one Flatwhite found. */
export function readPrinter(value: unknown, path = 'printer', partial = false): PrinterConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object with a prefix or entities`);
  const v = value as Record<string, unknown>;
  for (const key of ['prefix', 'name'] as const) if (v[key] != null && typeof v[key] !== 'string') throw new Error(`${path}.${key} must be text`);
  const config: PrinterConfig = {};
  if (v.prefix != null) config.prefix = v.prefix as string;
  if (v.name != null) config.name = v.name as string;
  const entities = readEntities(v.entities, PRINTER_KEYS, `${path}.entities`);
  if (entities) config.entities = entities;
  if (!partial && !printerIds(config).status) throw new Error(`${path} needs a prefix, or ${path}.entities.status`);
  return config;
}

const STATUS: Record<string, string> = {
  running: 'Printing', pause: 'Paused', finish: 'Finished', failed: 'Failed', idle: 'Idle',
  prepare: 'Preparing', slicing: 'Slicing', init: 'Starting', offline: 'Offline', unknown: 'Unknown',
};
const ACTIVE = new Set(['running', 'pause', 'prepare', 'slicing', 'init']);
/** How other printer integrations word what Bambu calls running / pause / finish / failed / idle / prepare / offline. */
const STATE_WORDS: [RegExp, string][] = [
  [/^(?:printing|running|busy|active)$/, 'running'],
  [/^(?:paused|pausing|resuming)$/, 'pause'],
  [/^(?:complete|completed|finished|done|success|successful)$/, 'finish'],
  [/^(?:error|failed|cancelled|canceled|cancelling|aborted)$/, 'failed'],
  [/^(?:standby|operational|ready|stopped)$/, 'idle'],
  [/^(?:preparing|heating|warmingup|starting)$/, 'prepare'],
  [/^(?:offline|disconnected|notconnected)$/, 'offline'],
];
/** A printer's status in the card's own words, whichever integration it comes from. What it doesn't recognise is left as it was. */
export function printState(raw?: string) {
  const state = (raw ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  return STATE_WORDS.find(([pattern]) => pattern.test(state))?.[1] ?? (raw ?? '').toLowerCase();
}
/** Hours, from a duration in whatever unit the integration reports: Bambu says hours, others seconds or minutes. */
export function hoursOf(entity?: Entity) {
  const value = Number(entity?.state);
  const unit = entity?.attributes.unit_of_measurement;
  return unit === 's' ? value / 3600 : unit === 'min' ? value / 60 : value;
}
const CONFIRM_MS = 4000;
const CAMERA_REFRESH_MS = 10000;

function words(s: string) { return s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()); }
/** "#RRGGBBAA" from Bambu → "#RRGGBB"; empty slots are transparent. */
function swatch(c?: string) { return c && /^#[0-9a-f]{6}/i.test(c) && !/^#[0-9a-f]{6}00$/i.test(c) ? c.slice(0, 7) : ''; }

export class FlatwhitePrinterCard extends HTMLElement {
  private root = this.attachShadow({ mode: 'open' });
  private config: PrinterConfig = {};
  private ids: EntityMap<PrinterKey> = {};
  private data?: Hass;
  private nodes: Record<string, HTMLElement> = {};
  private busy = false;
  private confirmStop = 0;
  private confirmTimer?: ReturnType<typeof setTimeout>;
  private cameraTimer?: ReturnType<typeof setInterval>;
  /** The stage shows the camera while printing; a tap switches to the model preview and back. */
  private showModel = false;

  static get observedAttributes() { return ['appearance']; }
  attributeChangedCallback() { this.applyAppearance(); }

  setConfig(config: PrinterConfig) {
    const next = { ...config, entities: readEntities(config.entities, PRINTER_KEYS, 'entities') };
    const ids = printerIds(next);
    if (!ids.status) throw new Error('Set the printer entity prefix, e.g. "p1s_01p00a3b0800406", or entities with its print status.');
    this.config = next;
    this.ids = ids;
    this.build();
    this.update();
  }
  set hass(value: Hass) { this.data = value; this.update(); }
  get hass() { return this.data as Hass; }
  connectedCallback() { this.build(); this.update(); this.cameraTimer = setInterval(() => this.refreshCamera(), CAMERA_REFRESH_MS); }
  disconnectedCallback() { if (this.confirmTimer) clearTimeout(this.confirmTimer); if (this.cameraTimer) clearInterval(this.cameraTimer); }
  getCardSize() { return 5; }
  getGridOptions() { return { columns: 12, rows: 4, min_columns: 6, min_rows: 3 }; }

  private eid(key: PrinterKey) { return this.ids[key] ?? ''; }
  private e(key: PrinterKey): Entity | undefined { const id = this.eid(key); return id ? this.data?.states[id] : undefined; }
  private st(key: PrinterKey) { return this.e(key)?.state; }

  private applyAppearance() {
    const card = this.nodes.card;
    if (!card) return;
    const dark = this.getAttribute('appearance') === 'dark';
    card.classList.toggle('dark', dark);
    card.classList.toggle('light', !dark);
  }

  private build() {
    if (this.nodes.card || !this.ids.status) return;
    const style = el('style');
    style.textContent = css + glass;
    const card = el('article', 'printer light');
    this.nodes.card = card;

    const head = el('header');
    const titles = el('div', 'titles');
    this.nodes.name = el('h2');
    this.nodes.status = el('p', 'status');
    this.nodes.detail = el('p', 'detail');
    titles.append(this.nodes.name, this.nodes.status, this.nodes.detail);
    this.nodes.chip = el('span', 'chip');

    // The printer's photo sits small in the header, like the vacuum's.
    const product = el('img', 'product');
    (product as HTMLImageElement).alt = '';
    bindPhoto(product as HTMLImageElement, photoUrl('printer.webp'));
    head.append(titles, this.nodes.chip, product);

    // Stage: camera while printing, otherwise the model preview of the last print.
    const stage = el('button', 'stage');
    (stage as HTMLButtonElement).type = 'button';
    stage.addEventListener('click', () => { this.showModel = !this.showModel; this.update(); });
    this.nodes.stage = stage;
    this.nodes.view = el('img', 'view');
    (this.nodes.view as HTMLImageElement).alt = '';
    this.nodes.badge = el('span', 'badge');
    stage.append(this.nodes.view, this.nodes.badge);

    // Progress: a capsule with the percentage and layers.
    const progress = el('div', 'progress');
    const bar = el('div', 'bar');
    this.nodes.fill = el('div', 'fill');
    bar.append(this.nodes.fill);
    const meta = el('div', 'meta');
    this.nodes.pct = el('span', 'pct');
    this.nodes.layers = el('span', 'layers');
    meta.append(this.nodes.pct, this.nodes.layers);
    progress.append(meta, bar);
    this.nodes.progress = progress;

    // Temperatures.
    const temps = el('div', 'temps');
    this.nodes.temps = temps;
    for (const [key, label, glyph] of [['nozzle', 'Nozzle', 'mdi:printer-3d-nozzle-heat-outline'], ['bed', 'Bed', 'mdi:radiator']] as const) {
      const t = el('div', 'temp');
      const l = el('span', 'temp-label');
      l.append(icon(glyph), el('span', '', label));
      this.nodes[`${key}Value`] = el('span', 'temp-value');
      this.nodes[`${key}Target`] = el('span', 'temp-target');
      const v = el('span', 'temp-reading');
      v.append(this.nodes[`${key}Value`], this.nodes[`${key}Target`]);
      t.append(l, v);
      temps.append(t);
    }

    // AMS slots.
    this.nodes.ams = el('div', 'ams');
    this.nodes.ams.setAttribute('aria-label', 'Filament');

    // Actions: light, camera, pause/resume and stop (when the integration offers them).
    const actions = el('div', 'actions');
    const mk = (cls: string, glyph: string, label: string, fn: () => void) => {
      const b = el('button', `round ${cls}`);
      (b as HTMLButtonElement).type = 'button';
      b.setAttribute('aria-label', label);
      b.title = label;
      b.append(icon(glyph));
      b.addEventListener('click', fn);
      const wrap = el('div', 'action');
      wrap.append(b, el('span', 'action-label', label));
      actions.append(wrap);
      return b;
    };
    this.nodes.light = mk('light-btn', 'mdi:lightbulb-outline', 'Light', () => {
      const on = this.e('light')?.state === 'on';
      void this.call('light', on ? 'turn_off' : 'turn_on', { entity_id: this.eid('light') });
    });
    this.nodes.camera = mk('camera-btn', 'mdi:cctv', 'Camera', () => moreInfo(this, this.eid('camera')));
    this.nodes.pause = mk('pause-btn', 'mdi:pause', 'Pause', () => {
      const paused = printState(this.st('status')) === 'pause';
      void this.call('button', 'press', { entity_id: this.eid(paused ? 'resume' : 'pause') });
    });
    this.nodes.stop = mk('stop-btn', 'mdi:stop', 'Stop', () => void this.stop());

    this.nodes.error = el('p', 'error');
    this.nodes.error.setAttribute('role', 'alert');
    this.nodes.error.hidden = true;

    const body = el('div', 'body');
    const side = el('div', 'side');
    side.append(progress, temps, this.nodes.ams);
    body.append(stage, side);
    card.append(head, body, actions, this.nodes.error);
    this.root.replaceChildren(style, card);
    this.applyAppearance();
  }

  private async call(domain: string, service: string, data: Record<string, unknown>) {
    if (this.busy || !this.data) return;
    this.busy = true;
    this.setError('');
    this.update();
    try {
      await this.data.callService(domain, service, data);
    } catch (err) {
      const message = `The printer didn't respond: ${(err as Error)?.message || 'try again'}`;
      this.setError(message);
      emitError(this, message);
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private stop() {
    if (Date.now() - this.confirmStop > CONFIRM_MS) {
      this.confirmStop = Date.now();
      if (this.confirmTimer) clearTimeout(this.confirmTimer);
      this.confirmTimer = setTimeout(() => { this.confirmStop = 0; this.update(); }, CONFIRM_MS);
      this.update();
      return;
    }
    this.confirmStop = 0;
    return this.call('button', 'press', { entity_id: this.eid('stop') });
  }

  private setError(message: string) {
    if (!this.nodes.error) return;
    setText(this.nodes.error, message);
    this.nodes.error.hidden = !message;
  }

  /** A fresh camera frame (the proxy URL carries its own access token). */
  private refreshCamera() {
    const img = this.nodes.view as HTMLImageElement | undefined;
    if (!img || img.dataset.kind !== 'camera' || document.hidden) return;
    const pic = this.e('camera')?.attributes.entity_picture;
    if (pic) img.src = `${pic}${pic.includes('?') ? '&' : '?'}t=${Date.now()}`;
  }

  private update() {
    if (!this.nodes.card || !this.data) return;
    const n = this.nodes;
    const live = connected(this.data);
    const status = printState(this.st('status') ?? 'unavailable');
    const online = this.e('online')?.state !== 'off' && status !== 'offline' && status !== 'unavailable';
    const active = ACTIVE.has(status);
    const stage = this.st('stage') ?? 'idle';
    const task = this.st('task');
    const hasTask = !!task && !['unknown', 'unavailable', ''].includes(task);
    const progress = Math.max(0, Math.min(100, Number(this.st('progress')) || 0));
    const layer = Number(this.st('layer'));
    const layers = Number(this.st('layers'));
    const end = new Date(this.st('end_time') ?? '');
    const hoursLeft = hoursOf(this.e('remaining'));
    const locale = this.data.locale?.language || navigator.language;

    n.card.dataset.state = status;
    setText(n.name, this.config.name || this.st('name') || 'Printer');
    const label = STATUS[status] ?? words(status);
    setText(n.status, [online ? label : 'Offline', hasTask && status !== 'idle' ? task : ''].filter(Boolean).join(' · '));

    let detail = '';
    if (active && status !== 'pause') {
      const mins = Number.isFinite(hoursLeft) ? Math.round(hoursLeft * 60) : NaN;
      const at = !Number.isNaN(end.getTime()) ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(end) : '';
      if (status === 'running' && Number.isFinite(mins) && mins > 0) detail = `${mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`} left${at ? ` · done at ${at}` : ''}`;
      else if (stage !== 'idle') detail = words(stage);
    } else if (status === 'pause') detail = stage.startsWith('paused_') ? words(stage.replace(/^paused_/, '')) : 'Paused';
    else if (status === 'finish' && !Number.isNaN(end.getTime())) detail = `Finished at ${new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(end)}`;
    else if (status === 'finish') detail = 'Ready for the next print';
    else if (online) detail = 'Ready to print';
    setText(n.detail, detail);
    n.detail.hidden = !detail;

    const hms = this.e('errors')?.state === 'on' || this.e('print_error')?.state === 'on';
    setText(n.chip, hms ? 'Needs attention' : online ? '' : 'Offline');
    n.chip.hidden = !n.chip.textContent;
    n.chip.classList.toggle('warn', hms);

    // Stage: camera while printing (tap for the model), otherwise the last print's model preview.
    const cam = this.e('camera');
    const cover = this.e('cover');
    const useCamera = active && !!cam && cam.state !== 'unavailable' && !this.showModel;
    const modelPic = hasTask ? cover?.attributes.entity_picture : undefined;
    const pic = useCamera ? cam?.attributes.entity_picture : modelPic;
    const img = n.view as HTMLImageElement;
    const kind = useCamera ? 'camera' : 'model';
    if (pic) {
      if (img.dataset.kind !== kind || (kind === 'model' && img.dataset.src !== pic)) {
        img.dataset.kind = kind;
        img.dataset.src = pic;
        img.src = kind === 'camera' ? `${pic}${pic.includes('?') ? '&' : '?'}t=${Date.now()}` : pic;
      }
    } else { img.removeAttribute('src'); delete img.dataset.kind; delete img.dataset.src; }
    img.hidden = !pic;
    n.stage.classList.toggle('camera', useCamera);
    n.stage.hidden = !pic;
    setText(n.badge, useCamera ? 'Live' : pic && active ? 'Model' : '');
    n.badge.hidden = !n.badge.textContent;
    n.stage.setAttribute('aria-label', useCamera ? 'Camera. Tap to show the model' : 'Model preview');
    (n.stage as HTMLButtonElement).disabled = !active;

    // Progress: needs a progress entity, or it would sit at 0% for the whole print.
    const showProgress = !!this.eid('progress') && (active || status === 'finish');
    n.progress.hidden = !showProgress;
    n.fill.style.width = `${status === 'finish' ? 100 : progress}%`;
    setText(n.pct, `${Math.round(status === 'finish' ? 100 : progress)}%`);
    setText(n.layers, Number.isFinite(layer) && Number.isFinite(layers) && layers > 0 ? `Layer ${layer} of ${layers}` : '');

    // Temperatures: a tile for each the printer has a sensor for.
    let tiles = 0;
    for (const key of ['nozzle', 'bed'] as const) {
      const tile = n[`${key}Value`].parentElement!.parentElement!;
      tile.hidden = !this.eid(key);
      if (tile.hidden) continue;
      tiles++;
      const now = Number(this.st(key));
      const target = Number(this.st(`${key}_target`));
      setText(n[`${key}Value`], Number.isFinite(now) ? `${Math.round(now)}°` : '–');
      setText(n[`${key}Target`], Number.isFinite(target) && target > 0 ? `→ ${Math.round(target)}°` : '');
      tile.classList.toggle('heating', Number.isFinite(target) && target > 0);
    }
    n.temps.hidden = !tiles;
    n.temps.classList.toggle('single', tiles === 1);

    // AMS: one swatch per tray, the active one ringed.
    const trays = (['tray_1', 'tray_2', 'tray_3', 'tray_4'] as const).map((key) => this.e(key)).filter(Boolean) as Entity[];
    const ext = this.e('external_spool');
    const slots = trays.length ? trays : ext ? [ext] : [];
    const sig = slots.map((t) => `${t.state}|${t.attributes.color}|${t.attributes.active}|${t.attributes.remain}`).join(';');
    if (n.ams.dataset.sig !== sig) {
      n.ams.dataset.sig = sig;
      n.ams.replaceChildren(...slots.map((t, i) => {
        const a = t.attributes;
        const empty = a.empty === true || t.state === 'Empty';
        const slot = el('div', `slot${empty ? ' empty' : ''}${a.active ? ' active' : ''}`);
        const dot = el('span', 'swatch');
        const colour = swatch(a.color);
        if (colour) dot.style.setProperty('--c', colour);
        const name = empty ? 'Empty' : String(a.name || t.state).replace(/^Bambu\s+/, '');
        const remain = Number(a.remain);
        slot.append(dot, el('span', 'slot-name', name), el('span', 'slot-meta', empty ? `Slot ${a.slot ?? i + 1}` : remain >= 0 ? `${remain}%` : String(a.type || '')));
        slot.title = empty ? `Slot ${a.slot ?? i + 1}: empty` : `${a.name || t.state}${remain >= 0 ? `, ${remain}% left` : ''}`;
        return slot;
      }));
    }
    n.ams.hidden = !slots.length;

    // Actions.
    const light = this.e('light');
    n.light.parentElement!.hidden = !light;
    n.light.classList.toggle('lit', light?.state === 'on');
    n.light.setAttribute('aria-pressed', String(light?.state === 'on'));
    (n.light as HTMLButtonElement).disabled = !live || this.busy || !light || light.state === 'unavailable';
    n.camera.parentElement!.hidden = !cam;
    const canPause = !!this.e('pause') || !!this.e('resume');
    n.pause.parentElement!.hidden = !canPause || !active;
    const paused = status === 'pause';
    setChildren(n.pause, String(paused), () => [icon(paused ? 'mdi:play' : 'mdi:pause')]);
    setText(n.pause.parentElement!.querySelector('.action-label')!, paused ? 'Resume' : 'Pause');
    (n.pause as HTMLButtonElement).disabled = !live || this.busy;
    const confirming = Date.now() - this.confirmStop < CONFIRM_MS;
    n.stop.parentElement!.hidden = !this.e('stop') || !active;
    n.stop.classList.toggle('confirm', confirming);
    setText(n.stop.parentElement!.querySelector('.action-label')!, confirming ? 'Tap again' : 'Stop');
    (n.stop as HTMLButtonElement).disabled = !live || this.busy;
  }
}
