import { domainOf, isEntityId, readEntities, type EntityMap } from './entities';
import type { Entity, Hass } from './types';

/**
 * What the robot vacuum card needs from Home Assistant, and how it finds it.
 *
 * Every integration lays a vacuum out differently: Dreame names the map camera after the vacuum and
 * puts room geometry on it, Roborock exposes the map as an `image` entity and lists rooms through a
 * service, others use neither. So the card asks for logical keys (`map`, `battery`, `room` …) and this
 * module answers each one, in order: what the YAML says, what sits on the vacuum's own device, then
 * the name-based convention the card started with. Nothing here touches the DOM.
 */
export const VACUUM_KEYS = ['map', 'battery', 'charging', 'room', 'area', 'time', 'error', 'mode', 'suction', 'water', 'route', 'selected_map'] as const;
export type VacuumKey = typeof VACUUM_KEYS[number];

export interface VacuumRoom { id: number | string; name: string; icon?: string }
/** A service to call as `domain.service` with its data. `{rooms}` and `{entity_id}` in the data are replaced by what is being cleaned. */
export interface ServiceCall { service: string; data?: Record<string, unknown> }

export interface VacuumConfig {
  type?: string;
  entity: string;
  name?: string;
  /** The map picture: an `image` or `camera` entity. Shorthand for `entities.map`. */
  map?: string;
  /** `false` hides the map, and with it the room pins on it: rooms are then picked from the list, and what a clean has covered shows in a line under the status. */
  show_map?: boolean;
  /** Rooms to offer when the integration doesn't list them. Their ids are what the clean service expects. */
  rooms?: VacuumRoom[];
  /** How to clean just the picked rooms, for integrations Flatwhite doesn't know. */
  clean_rooms?: ServiceCall;
  /**
   * Rooms picked from a list (rather than on the map): `list` keeps them under the map, `menu` folds them behind a toggle ("Choose rooms to
   * clean": tap it to show them, tap again to hide them) so the card stays small, and `auto` (the default) lists a few and folds many.
   * `popup`, from an earlier version, means `menu`.
   */
  rooms_view?: 'auto' | 'menu' | 'list';
  entities?: EntityMap<VacuumKey>;
}

const MAP_DOMAINS = ['image', 'camera'];

/**
 * Checks a `vacuum:` block written as YAML and returns it tidied. Throws with the path to the first mistake.
 * `partial` lets the entity be left out, for a block that adjusts the vacuum Flatwhite found.
 */
export function readVacuum(value: unknown, path = 'vacuum', partial = false): VacuumConfig {
  const at = (key: string) => (path ? `${path}.${key}` : key);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path || 'vacuum'} must be a vacuum entity id or an object with an entity`);
  const v = value as Record<string, unknown>;
  const given = !partial || v.entity != null;
  if (given && (typeof v.entity !== 'string' || !v.entity.startsWith('vacuum.') || !isEntityId(v.entity))) throw new Error(`${at('entity')} must be a vacuum entity, for example vacuum.my_robot`);
  const out: VacuumConfig = { entity: (v.entity as string | undefined) ?? '' };
  if (v.name != null) { if (typeof v.name !== 'string') throw new Error(`${at('name')} must be text`); out.name = v.name; }
  const entities = readEntities(v.entities, VACUUM_KEYS, at('entities'));
  if (entities) out.entities = entities;
  if (v.map != null) {
    if (!isEntityId(v.map) || !MAP_DOMAINS.includes(domainOf(v.map))) throw new Error(`${at('map')} must be an image or camera entity, for example image.my_robot_map`);
    out.map = v.map;
  }
  if (out.entities?.map && !MAP_DOMAINS.includes(domainOf(out.entities.map))) throw new Error(`${at('entities.map')} must be an image or camera entity`);
  if (v.rooms != null) {
    if (!Array.isArray(v.rooms)) throw new Error(`${at('rooms')} must be a list such as [{ id: 16, name: Kitchen }]`);
    out.rooms = v.rooms.map((room: any, i) => {
      const id = room?.id;
      if ((typeof id !== 'number' && typeof id !== 'string') || id === '' || typeof room?.name !== 'string' || !room.name) throw new Error(`${at(`rooms[${i}]`)} needs an id and a name, for example { id: 16, name: Kitchen }`);
      return { id, name: room.name, ...(typeof room.icon === 'string' ? { icon: room.icon } : {}) };
    });
  }
  if (v.show_map != null) {
    if (typeof v.show_map !== 'boolean') throw new Error(`${at('show_map')} must be true or false`);
    out.show_map = v.show_map;
  }
  if (v.rooms_view != null) {
    // `popup` is what `menu` was called while the rooms opened in a dialog.
    const view = v.rooms_view === 'popup' ? 'menu' : v.rooms_view;
    if (view !== 'auto' && view !== 'menu' && view !== 'list') throw new Error(`${at('rooms_view')} must be auto, menu or list`);
    out.rooms_view = view;
  }
  if (v.clean_rooms != null) {
    const call = v.clean_rooms as Record<string, unknown> | null;
    if (!call || typeof call !== 'object' || typeof call.service !== 'string' || !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(call.service)) throw new Error(`${at('clean_rooms.service')} must be a service such as vacuum.send_command`);
    if (call.data != null && (typeof call.data !== 'object' || Array.isArray(call.data))) throw new Error(`${at('clean_rooms.data')} must be a mapping`);
    out.clean_rooms = { service: call.service, ...(call.data ? { data: call.data as Record<string, unknown> } : {}) };
  }
  return out;
}

/** What each companion entity looks like on a vacuum's device: its kind, how integrations key it, and the name-based convention. */
interface Companion { domain: string; keys?: string[]; deviceClass?: string; suffixes: string[] }
const COMPANIONS: Record<Exclude<VacuumKey, 'map'>, Companion> = {
  battery: { domain: 'sensor', deviceClass: 'battery', suffixes: ['battery_level', 'battery'] },
  charging: { domain: 'binary_sensor', keys: ['charging', 'battery_charging'], deviceClass: 'battery_charging', suffixes: ['charging_state', 'charging'] },
  room: { domain: 'sensor', keys: ['current_room'], suffixes: ['current_room'] },
  area: { domain: 'sensor', keys: ['cleaning_area', 'cleaned_area'], suffixes: ['cleaned_area', 'cleaning_area'] },
  time: { domain: 'sensor', keys: ['cleaning_time'], suffixes: ['cleaning_time'] },
  error: { domain: 'sensor', keys: ['vacuum_error', 'error'], suffixes: ['error', 'vacuum_error'] },
  mode: { domain: 'select', keys: ['cleaning_mode'], suffixes: ['cleaning_mode'] },
  suction: { domain: 'select', keys: ['suction_level'], suffixes: ['suction_level'] },
  water: { domain: 'select', keys: ['mop_pad_humidity', 'mop_intensity', 'water_flow'], suffixes: ['mop_pad_humidity', 'mop_intensity', 'water_flow'] },
  route: { domain: 'select', keys: ['cleaning_route', 'mop_mode'], suffixes: ['cleaning_route', 'mop_mode'] },
  selected_map: { domain: 'select', keys: ['selected_map'], suffixes: ['selected_map'] },
};

/** The entities of each device, from the registry: built once per registry, which Home Assistant replaces when it changes. */
const deviceIndex = new WeakMap<object, Map<string, string[]>>();
function entitiesOfDevice(registry: Record<string, any>, deviceId: string): string[] {
  let index = deviceIndex.get(registry);
  if (!index) {
    index = new Map();
    for (const [id, entry] of Object.entries(registry)) {
      const device = entry?.device_id;
      if (!device) continue;
      const list = index.get(device);
      if (list) list.push(id); else index.set(device, [id]);
    }
    deviceIndex.set(registry, index);
  }
  return index.get(deviceId) ?? [];
}

export type Profile = 'dreame' | 'roborock' | 'xiaomi' | 'generic';
/** Integrations whose room cleaning Flatwhite knows. With no registry to say, the card assumes Dreame, as it always did. */
export function profileOf(platform?: string): Profile {
  return platform === 'roborock' ? 'roborock' : platform === 'xiaomi_miio' ? 'xiaomi' : !platform || platform === 'dreame_vacuum' ? 'dreame' : 'generic';
}

export interface VacuumBinding {
  platform?: string;
  profile: Profile;
  ids: EntityMap<VacuumKey>;
}

const stamp = (e?: Entity) => { const at = Date.parse(e?.state ?? ''); return Number.isFinite(at) ? at : 0; };

/** Finds each companion entity of a vacuum. */
export function bindVacuum(hass: Hass | undefined, config: VacuumConfig): VacuumBinding {
  const states = hass?.states ?? {}, registry = hass?.entities;
  const entry = registry?.[config.entity];
  const object = config.entity.split('.')[1] ?? '';
  const siblings = entry?.device_id && registry ? entitiesOfDevice(registry, entry.device_id).filter(id => states[id]) : [];
  const keyOf = (id: string) => registry?.[id]?.translation_key as string | undefined;
  const ids: EntityMap<VacuumKey> = {};

  for (const [key, spec] of Object.entries(COMPANIONS) as [Exclude<VacuumKey, 'map'>, Companion][]) {
    const written = config.entities?.[key];
    if (written !== undefined) { ids[key] = written; continue; }
    const same = siblings.filter(id => domainOf(id) === spec.domain);
    // A translation key is the surest sign, and survives renaming and other languages. Then the name convention, then the kind of sensor.
    ids[key] = spec.keys?.map(k => same.find(id => keyOf(id) === k)).find(Boolean)
      ?? spec.suffixes.map(s => `${spec.domain}.${object}_${s}`).find(id => states[id])
      ?? (spec.deviceClass ? same.find(id => states[id].attributes.device_class === spec.deviceClass) : undefined);
  }

  const mapWritten = config.entities?.map ?? config.map;
  if (mapWritten !== undefined) ids.map = mapWritten;
  else {
    const current = states[ids.selected_map ?? '']?.state?.toLowerCase();
    const candidates = siblings.filter(id => MAP_DOMAINS.includes(domainOf(id)));
    const name = (id: string) => String(states[id].attributes.friendly_name ?? id).toLowerCase();
    const named = (id: string) => !!current && (name(id) === current || name(id).endsWith(` ${current}`));
    // A map on the vacuum's own device. Several (one per floor): the one named like the map the vacuum has selected, else one that looks like a map, else the most recently drawn.
    const rank = (id: string) => [states[id].state === 'unavailable' ? 0 : 1, id === `camera.${object}_map` ? 1 : 0, named(id) ? 1 : 0, /map/.test(id) ? 1 : 0, stamp(states[id])];
    candidates.sort((a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return a.localeCompare(b); });
    ids.map = candidates[0] ?? [`camera.${object}_map`, `image.${object}_map`].find(id => states[id]);
  }
  return { platform: entry?.platform, profile: profileOf(entry?.platform), ids };
}

/** `{rooms}` and `{entity_id}` replaced in a service's data, wherever they stand alone as a value. */
export function fill(value: unknown, vars: Record<string, unknown>): unknown {
  if (typeof value === 'string') { const m = /^\{(\w+)\}$/.exec(value); return m && m[1] in vars ? vars[m[1]] : value; }
  if (Array.isArray(value)) return value.map(v => fill(v, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  return value;
}

/** How to clean chosen rooms: the YAML's way, else the one Flatwhite knows for this integration. Undefined when there isn't one, and then rooms are only shown. */
export function cleanCall(config: VacuumConfig, binding: VacuumBinding, hass?: Hass): ServiceCall | undefined {
  if (config.clean_rooms) return config.clean_rooms;
  const target = { entity_id: '{entity_id}' };
  if (binding.profile === 'dreame') return { service: 'dreame_vacuum.vacuum_clean_segment', data: { ...target, segments: '{rooms}' } };
  if (binding.profile === 'xiaomi') return { service: 'xiaomi_miio.vacuum_clean_segment', data: { ...target, segments: '{rooms}' } };
  if (binding.profile === 'roborock') {
    // The custom Roborock integration has a service for it; the core one takes the raw command.
    return hass?.services?.roborock?.vacuum_clean_segment
      ? { service: 'roborock.vacuum_clean_segment', data: { ...target, segments: '{rooms}' } }
      : { service: 'vacuum.send_command', data: { ...target, command: 'app_segment_clean', params: [{ segments: '{rooms}' }] } };
  }
  return undefined;
}

/** The integration exposes rooms as a Python-repr string; turn it into data without eval. */
export function parseRooms(value: unknown): { id: number; name: string; icon?: string }[] {
  let data: any = value;
  if (typeof value === 'string') {
    try {
      data = JSON.parse(value.replace(/'/g, '"').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null'));
    } catch { return []; }
  }
  if (!data || typeof data !== 'object') return [];
  // Dreame keys its list of rooms by map name; Ecovacs maps room names to ids, which is no list of rooms.
  const list = Array.isArray(data) ? data : Object.values(data)[0];
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && typeof r.id === 'number' && typeof r.name === 'string')
    .map((r) => ({ id: r.id, name: r.name, icon: r.icon }));
}

/** A room on the map: its centre and bounds in the vacuum's own coordinates. */
export interface MapRoom { id: number | string; name: string; icon: string; x: number; y: number; x0: number; x1: number; y0: number; y1: number }
const num = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);

/**
 * Room geometry as map entities report it: an object keyed by room id (or a list), each room with
 * x0 / y0 / x1 / y1 bounds and optionally a centre x / y. Rooms without bounds can't be tapped on the map.
 */
export function mapRooms(raw: unknown): MapRoom[] {
  const entries: [unknown, any][] = Array.isArray(raw) ? raw.map((r, i) => [i, r]) : raw && typeof raw === 'object' ? Object.entries(raw) : [];
  return entries.flatMap(([key, r]) => {
    const [x0, y0, x1, y1] = [r?.x0, r?.y0, r?.x1, r?.y1].map(num);
    if (![x0, y0, x1, y1].every(Number.isFinite)) return [];
    const x = num(r.x ?? r.pos_x), y = num(r.y ?? r.pos_y);
    const id = r.room_id ?? r.id ?? (Number.isFinite(Number(key)) ? Number(key) : key);
    return [{
      id, name: typeof r.name === 'string' && r.name ? r.name : `Room ${id}`, icon: typeof r.icon === 'string' ? r.icon : 'mdi:floor-plan',
      x: Number.isFinite(x) ? x : (x0 + x1) / 2, y: Number.isFinite(y) ? y : (y0 + y1) / 2,
      x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(y0, y1), y1: Math.max(y0, y1),
    }];
  });
}

export interface Calibration { toImage(x: number, y: number): { x: number; y: number }; toVacuum(x: number, y: number): { x: number; y: number } }
/** Affine transform from the integration's three calibration points (vacuum mm ↔ map image pixels). */
export function calibration(points: unknown): Calibration | undefined {
  if (!Array.isArray(points) || points.length < 3) return undefined;
  const [p0, p1, p2] = points as { vacuum: { x: number; y: number }; map: { x: number; y: number } }[];
  if (![p0, p1, p2].every(p => p?.vacuum && p?.map)) return undefined;
  const dx1 = p1.vacuum.x - p0.vacuum.x, dy2 = p2.vacuum.y - p0.vacuum.y;
  if (!dx1 || !dy2) return undefined;
  const a = (p1.map.x - p0.map.x) / dx1, c = (p1.map.y - p0.map.y) / dx1;
  const b = (p2.map.x - p0.map.x) / dy2, d = (p2.map.y - p0.map.y) / dy2;
  const det = a * d - b * c;
  return {
    toImage: (x, y) => ({ x: p0.map.x + a * (x - p0.vacuum.x) + b * (y - p0.vacuum.y), y: p0.map.y + c * (x - p0.vacuum.x) + d * (y - p0.vacuum.y) }),
    toVacuum: (mx, my) => {
      const u = mx - p0.map.x, w = my - p0.map.y;
      return { x: p0.vacuum.x + (d * u - b * w) / det, y: p0.vacuum.y + (-c * u + a * w) / det };
    },
  };
}

/** A floor plan as the Roborock integration lists it (`roborock.get_maps`). */
export interface FloorPlan { flag: number; name: string; rooms: VacuumRoom[] }

/** The maps in a `roborock.get_maps` response: `{ maps: [{ flag, name, rooms: { <id>: <name> } }] }`, per entity when the call had a target. */
export function parseFloorPlans(result: unknown, entity: string): FloorPlan[] {
  const response = (result as any)?.response ?? result;
  const own = response?.[entity] ?? response;
  const maps = Array.isArray(own?.maps) ? own.maps : [];
  return maps.map((m: any) => ({
    // A floor nobody named is "Map <flag>" to Home Assistant's selected-map select and image entity, though this service reports it blank.
    flag: Number(m?.flag), name: String(m?.name || `Map ${Number(m?.flag)}`),
    rooms: Object.entries(m?.rooms ?? {}).map(([id, name]) => ({ id: Number.isFinite(Number(id)) ? Number(id) : id, name: String(name) })),
  }));
}

const floorPlans = new Map<string, { owner: unknown; asked: number; plans?: FloorPlan[]; loading?: boolean }>();
const REFRESH_MS = 10 * 60 * 1000, RETRY_MS = 60 * 1000;
/**
 * Rooms for integrations that only list them through a service. They are fetched once per connection
 * (and again every ten minutes, in case rooms were renamed) and `onReady` runs when they arrive; until
 * then there are none to show. A failed call is retried a minute later at the earliest.
 */
export function floorPlansFor(hass: Hass, entity: string, onReady: () => void): FloorPlan[] | undefined {
  if (!hass.callWS || !hass.services?.roborock?.get_maps) return undefined;
  const owner = hass.connection || hass.callWS;
  let entry = floorPlans.get(entity);
  if (!entry || entry.owner !== owner) { entry = { owner, asked: 0 }; floorPlans.set(entity, entry); }
  const age = Date.now() - entry.asked;
  if (!entry.loading && age > (entry.plans ? REFRESH_MS : RETRY_MS)) {
    const mine = entry;
    mine.loading = true; mine.asked = Date.now();
    hass.callWS({ type: 'call_service', domain: 'roborock', service: 'get_maps', target: { entity_id: entity }, return_response: true })
      .then(res => { mine.plans = parseFloorPlans(res, entity); onReady(); })
      .catch(() => { /* rooms are an extra: the card works without them */ })
      .finally(() => { mine.loading = false; });
  }
  return entry.plans;
}
/**
 * The rooms of the floor the vacuum is on: the map it has selected, else the only one. With several
 * floors and no way to tell which, none: room ids repeat from floor to floor, so another floor's
 * "Kitchen" would send the vacuum to the wrong room.
 */
export function currentRooms(plans: FloorPlan[] | undefined, selectedMap?: string): VacuumRoom[] {
  const plan = plans?.find(p => !!selectedMap && p.name.toLowerCase() === selectedMap.toLowerCase()) ?? (plans?.length === 1 ? plans[0] : undefined);
  return plan?.rooms ?? [];
}
