import { el, icon, connected, emitError, setChildren, setText, type Hass, type Entity } from './types';
import css from './dishwasher.css' with { type: 'text' };
import glass from './glass.css' with { type: 'text' };
import { photo as photoUrl, bindPhoto } from './photos';
import { isEntityId, readEntities, resolveEntities, type EntityMap } from './entities';

/**
 * Dishwasher card for Home Connect (Bosch / Siemens / Neff) dishwashers:
 * live progress ring, finish time, door, programs, options, start and stop.
 *
 * Home Connect names every entity after the appliance, so a prefix finds them all. `entities`
 * points any of them somewhere else, for an entity that was renamed or comes from elsewhere.
 */
const DISHWASHER = {
  state: ['sensor', 'operation_state'], progress: ['sensor', 'program_progress'], finish: ['sensor', 'program_finish_time'], door: ['sensor', 'door'],
  remote_start: ['binary_sensor', 'remote_start'], program: ['select', 'active_program'], selected_program: ['select', 'selected_program'],
  extra_dry: ['switch', 'extra_dry'], vario_speed: ['switch', 'vario_speed'], intensive_zone: ['switch', 'intensive_zone'], hygiene: ['switch', 'hygiene'],
  stop: ['button', 'stop_program'],
} as const;
/** `salt` and `rinse_aid` are the refill warnings: Home Connect has several sensors for each, so a prefix checks them all and a mapped entity replaces them. */
export type DishwasherKey = keyof typeof DISHWASHER | 'salt' | 'rinse_aid';
export const DISHWASHER_KEYS = [...Object.keys(DISHWASHER), 'salt', 'rinse_aid'] as DishwasherKey[];
const REFILL: Record<'salt' | 'rinse_aid', string[]> = {
  salt: ['salt_nearly_empty', 'salt_lack', 'program_blocked_salt_lack'],
  rinse_aid: ['rinse_aid_nearly_empty', 'rinse_aid_lack'],
};

export interface DishwasherConfig {
  type?: string;
  /** Entity prefix: "dishwasher" for sensor.dishwasher_operation_state etc. */
  prefix?: string;
  name?: string;
  entities?: EntityMap<DishwasherKey>;
}
/** Entity ids by key for this dishwasher. */
export function dishwasherIds(config?: DishwasherConfig): EntityMap<DishwasherKey> {
  return resolveEntities(DISHWASHER, config?.prefix, config?.entities);
}

/**
 * The dashboard card's `dishwasher:` setting as this card takes it. A plain `sensor.…_operation_state`
 * is the usual way to name one; an object adds `prefix`, `name` and `entities`. `partial` lets the
 * dishwasher itself be left out, for a block that adjusts the one Flatwhite found.
 */
export function readDishwasher(value: unknown, path = 'dishwasher', partial = false): DishwasherConfig | undefined {
  if (typeof value === 'string') { const prefix = /^sensor\.(.+)_operation_state$/.exec(value)?.[1]; return prefix ? { prefix } : undefined; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be the dishwasher's operation state sensor or an object with entities`);
  const v = value as Record<string, unknown>;
  for (const key of ['entity', 'prefix', 'name'] as const) if (v[key] != null && typeof v[key] !== 'string') throw new Error(`${path}.${key} must be text`);
  if (v.entity != null && !isEntityId(v.entity)) throw new Error(`${path}.entity must be the operation state sensor, for example sensor.dishwasher_operation_state`);
  const entities = readEntities(v.entities, DISHWASHER_KEYS, `${path}.entities`);
  const fromEntity = v.entity ? /^sensor\.(.+)_operation_state$/.exec(v.entity as string)?.[1] : undefined;
  const prefix = (v.prefix as string | undefined) ?? fromEntity;
  const config: DishwasherConfig = {};
  if (prefix) config.prefix = prefix;
  if (v.name != null) config.name = v.name as string;
  const all = v.entity && !fromEntity ? { state: v.entity as string, ...entities } : entities;
  if (all) config.entities = all;
  if (!partial && !prefix && !all?.state) throw new Error(`${path} needs a prefix, or ${path}.entities.state`);
  return config;
}

const PROGRAMS: Record<string, string> = {
  intensiv_70: 'Intensive 70°', auto_2: 'Auto', eco_50: 'Eco 50°', pre_rinse: 'Pre-rinse',
  quick_65: 'Quick 65°', quick_45: 'Quick 45°', machine_care: 'Machine care', glas_40: 'Glass 40°', night_wash: 'Silence',
};
const OPTIONS: [DishwasherKey, string, string][] = [
  ['extra_dry', 'Extra dry', 'mdi:weather-sunny'],
  ['vario_speed', 'Speed+', 'mdi:fast-forward'],
  ['intensive_zone', 'Intensive zone', 'mdi:arrow-collapse-down'],
  ['hygiene', 'Hygiene+', 'mdi:shield-check-outline'],
];
const STATE: Record<string, string> = {
  inactive: 'Off', ready: 'Ready', delayedstart: 'Delayed start', run: 'Washing', pause: 'Paused',
  actionrequired: 'Needs attention', finished: 'Finished', error: 'Error', aborting: 'Stopping',
};
const CONFIRM_MS = 4000;

export function programName(option: string) {
  const key = option.replace(/^.*_program_/, '');
  return PROGRAMS[key] ?? key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export class FlatwhiteDishwasherCard extends HTMLElement {
  private root = this.attachShadow({ mode: 'open' });
  private config: DishwasherConfig = {};
  private ids: EntityMap<DishwasherKey> = {};
  private data?: Hass;
  private nodes: Record<string, HTMLElement> = {};
  private optionButtons: { key: DishwasherKey; button: HTMLButtonElement }[] = [];
  private busy = false;
  private confirmStop = 0;
  private confirmTimer?: ReturnType<typeof setTimeout>;

  static get observedAttributes() { return ['appearance']; }
  attributeChangedCallback() { this.applyAppearance(); }

  setConfig(config: DishwasherConfig) {
    const next = { ...config, entities: readEntities(config.entities, DISHWASHER_KEYS, 'entities') };
    const ids = dishwasherIds(next);
    if (!ids.state) throw new Error('Set the dishwasher entity prefix, e.g. "dishwasher", or entities with its operation state.');
    this.config = next;
    this.ids = ids;
    this.build();
    this.update();
  }
  set hass(value: Hass) { this.data = value; this.update(); }
  get hass() { return this.data as Hass; }
  connectedCallback() { this.build(); this.update(); }
  disconnectedCallback() { if (this.confirmTimer) clearTimeout(this.confirmTimer); }
  getCardSize() { return 5; }
  getGridOptions() { return { columns: 12, rows: 4, min_columns: 6, min_rows: 3 }; }

  private eid(key: DishwasherKey) { return this.ids[key] ?? ''; }
  private e(key: DishwasherKey): Entity | undefined { const id = this.eid(key); return id ? this.data?.states[id] : undefined; }
  /** The refill warnings to check: the mapped entity, else every sensor Home Connect has for it. */
  private refill(key: 'salt' | 'rinse_aid'): string[] {
    if (this.ids[key] !== undefined) return this.ids[key] ? [this.ids[key]!] : [];
    return this.config.prefix ? REFILL[key].map((suffix) => `sensor.${this.config.prefix}_${suffix}`) : [];
  }

  private applyAppearance() {
    const card = this.nodes.card;
    if (!card) return;
    const dark = this.getAttribute('appearance') === 'dark';
    card.classList.toggle('dark', dark);
    card.classList.toggle('light', !dark);
  }

  private build() {
    if (this.nodes.card || !this.ids.state) return;
    const style = el('style');
    style.textContent = css + glass;
    const card = el('article', 'dishwasher light');
    this.nodes.card = card;

    const head = el('header');
    const ring = el('div', 'ring');
    ring.setAttribute('role', 'img');
    this.nodes.ring = ring;
    const ringIcon = el('span', 'ring-icon');
    ringIcon.append(icon('mdi:dishwasher'));
    this.nodes.percent = el('span', 'ring-percent');
    ring.append(ringIcon, this.nodes.percent);
    const titles = el('div', 'titles');
    this.nodes.name = el('h2');
    this.nodes.status = el('p', 'status');
    this.nodes.detail = el('p', 'detail');
    this.nodes.salt = el('p', 'supply-warning');
    this.nodes.rinseAid = el('p', 'supply-warning');
    this.nodes.salt.hidden = this.nodes.rinseAid.hidden = true;
    titles.append(this.nodes.name, this.nodes.status, this.nodes.detail, this.nodes.salt, this.nodes.rinseAid);
    this.nodes.door = el('span', 'chip');
    const product = el('img', 'product');
    const glyph = el('span', 'product-fallback');
    glyph.append(icon('mdi:dishwasher'));
    bindPhoto(product, photoUrl('dishwasher.webp'), glyph);
    product.alt = '';
    head.append(ring, titles, this.nodes.door);
    const stage = el('div', 'stage');
    stage.append(product, glyph);

    this.nodes.programs = el('div', 'programs');
    this.nodes.programs.setAttribute('role', 'radiogroup');
    this.nodes.programs.setAttribute('aria-label', 'Program');

    const options = el('div', 'options');
    for (const [key, label, glyph] of OPTIONS) {
      const b = el('button', 'option');
      b.type = 'button';
      b.append(icon(glyph), el('span', '', label));
      b.addEventListener('click', () => {
        const on = this.e(key)?.state === 'on';
        void this.call('switch', on ? 'turn_off' : 'turn_on', { entity_id: this.eid(key) });
      });
      this.optionButtons.push({ key, button: b });
      options.append(b);
    }
    this.nodes.options = options;

    const actions = el('div', 'actions');
    this.nodes.actions = actions;
    this.nodes.start = el('button', 'primary');
    (this.nodes.start as HTMLButtonElement).type = 'button';
    this.nodes.start.addEventListener('click', () => void this.start());
    this.nodes.stop = el('button', 'secondary');
    (this.nodes.stop as HTMLButtonElement).type = 'button';
    this.nodes.stop.addEventListener('click', () => void this.stop());
    actions.append(this.nodes.start, this.nodes.stop);

    this.nodes.error = el('p', 'error');
    this.nodes.error.setAttribute('role', 'alert');
    this.nodes.error.hidden = true;

    card.append(head, stage, this.nodes.programs, options, actions, this.nodes.error);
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
      const message = `The dishwasher didn't respond: ${(err as Error)?.message || 'try again'}`;
      this.setError(message);
      emitError(this, message);
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private selected() { return this.e('selected_program')?.state ?? ''; }

  private start() {
    const program = this.selected();
    if (!program || program === 'unknown') { this.setError('Pick a program first.'); return; }
    return this.call('select', 'select_option', { entity_id: this.eid('program'), option: program });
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

  private update() {
    if (!this.nodes.card || !this.data) return;
    const n = this.nodes;
    const live = connected(this.data);
    const op = this.e('state')?.state ?? 'unavailable';
    const running = op === 'run' || op === 'pause' || op === 'delayedstart' || op === 'aborting';
    const progressRaw = Number(this.e('progress')?.state);
    // Without a progress entity a wash in progress has no percentage to show, rather than a 0% that never moves.
    const progress = Number.isFinite(progressRaw) ? Math.max(0, Math.min(100, progressRaw)) : running ? (this.eid('progress') ? 0 : NaN) : op === 'finished' ? 100 : NaN;
    const finish = new Date(this.e('finish')?.state ?? '');
    const door = this.e('door')?.state;
    // A dishwasher with no remote start entity can't say it is off: Start isn't held back, and nobody is told to turn it on.
    const remote = !this.eid('remote_start') || this.e('remote_start')?.state === 'on';
    const active = this.e('program')?.state;

    setText(n.name, this.config.name || 'Dishwasher');
    n.card.dataset.state = op;
    setText(n.status, [STATE[op] ?? (op === 'unavailable' ? 'Unavailable' : op),
      running && active && active !== 'unknown' ? programName(active) : ''].filter(Boolean).join(' · '));

    let detail = '';
    if (running && !Number.isNaN(finish.getTime())) {
      const mins = Math.max(0, Math.round((finish.getTime() - Date.now()) / 60000));
      const at = new Intl.DateTimeFormat(this.data.locale?.language || navigator.language, { hour: '2-digit', minute: '2-digit' }).format(finish);
      detail = `${mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`} left · done at ${at}`;
    } else if (op === 'finished') detail = 'Ready to unload';
    else if (!running && !remote && op !== 'unavailable') detail = 'Turn on Remote Start on the dishwasher to start it from here';
    setText(n.detail, detail);
    n.detail.hidden = !detail;

    // Home Connect reports refill warnings as enum event sensors (present / confirmed / off).
    for (const [node, key, label] of [
      [n.salt, 'salt', 'Salt'],
      [n.rinseAid, 'rinse_aid', 'Rinse aid'],
    ] as const) {
      // Only an active warning is shown. Home Connect marks every entity unavailable whenever the
      // dishwasher drops off Wi-Fi, which many do when switched off, so "unavailable" isn't news.
      const active = this.refill(key).some(id => ['present', 'confirmed'].includes(this.data?.states[id]?.state ?? ''));
      const message = active ? `${label} needs refilling` : '';
      setText(node, message);
      node.hidden = !message;
    }

    const pct = Number.isNaN(progress) ? 0 : progress;
    n.ring.style.setProperty('--p', String(pct));
    n.ring.classList.toggle('show-percent', running && !Number.isNaN(progress));
    n.ring.hidden = !running && op !== 'finished';
    setText(n.percent, `${Math.round(pct)}%`);
    n.ring.setAttribute('aria-label', running && !Number.isNaN(progress) ? `${Math.round(pct)}% done` : STATE[op] ?? op);

    setText(n.door, door === 'open' ? 'Door open' : door === 'locked' ? 'Locked' : door === 'closed' ? 'Door closed' : '');
    n.door.hidden = !n.door.textContent;
    n.door.classList.toggle('warn', door === 'open');

    // Programs: chips that change the selected program (only while idle).
    const sel = this.e('selected_program');
    const programs: string[] = sel?.attributes.options ?? [];
    const sig = programs.join('|');
    if (n.programs.dataset.sig !== sig) {
      n.programs.dataset.sig = sig;
      n.programs.replaceChildren(...programs.map((p) => {
        const b = el('button', 'program', programName(p));
        b.type = 'button';
        b.dataset.option = p;
        b.setAttribute('role', 'radio');
        b.addEventListener('click', () => void this.call('select', 'select_option', { entity_id: this.eid('selected_program'), option: p }));
        return b;
      }));
    }
    const current = running && active && active !== 'unknown' ? active : sel?.state;
    for (const b of n.programs.querySelectorAll<HTMLButtonElement>('.program')) {
      const on = b.dataset.option === current;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
      b.disabled = running || this.busy || !live;
    }
    n.programs.hidden = !programs.length;

    for (const { key, button } of this.optionButtons) {
      const s = this.e(key);
      button.hidden = !s;
      const on = s?.state === 'on';
      button.classList.toggle('selected', on);
      button.setAttribute('aria-pressed', String(on));
      button.disabled = running || this.busy || !live || !s || s.state === 'unavailable';
    }
    n.options.hidden = this.optionButtons.every(({ button }) => button.hidden);

    const startBtn = n.start as HTMLButtonElement;
    // Starting picks the selected program on the one that runs, and stopping presses its button: what isn't mapped isn't offered.
    const canStart = !!this.eid('program') && !!this.eid('selected_program');
    const canStop = !!this.eid('stop');
    startBtn.hidden = !canStart;
    n.stop.hidden = !canStop;
    n.actions.hidden = !canStart && !canStop;
    n.actions.classList.toggle('single', canStart !== canStop);
    const startLabel = running ? (op === 'pause' ? 'Paused' : 'Running') : 'Start';
    setChildren(startBtn, startLabel, () => [icon(running ? 'mdi:progress-clock' : 'mdi:play'), el('span', '', startLabel)]);
    startBtn.disabled = running || this.busy || !live || !remote || door === 'open' || op === 'unavailable';

    const confirming = Date.now() - this.confirmStop < CONFIRM_MS;
    const stopBtn = n.stop as HTMLButtonElement;
    const stopLabel = confirming ? 'Tap to stop' : 'Stop';
    setChildren(stopBtn, stopLabel, () => [icon('mdi:stop'), el('span', '', stopLabel)]);
    stopBtn.classList.toggle('confirm', confirming);
    stopBtn.disabled = !running || this.busy || !live;
  }
}
