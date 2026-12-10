/**
 * Entity mapping. Every card finds the entities it needs by convention (a name prefix, the device
 * they sit on, an integration's translation keys). An `entities:` block in the YAML replaces any
 * of them, key by key, so a device from an integration Flatwhite has never heard of can still
 * drive a card: point each thing the card shows or controls at the entity that provides it.
 *
 * A key set to `none` switches that part of the card off instead of looking for it.
 */
export type EntityMap<K extends string = string> = Partial<Record<K, string>>;
/** The naming convention an integration follows: key → [domain, suffix after the card's prefix]. */
export type EntitySpec<K extends string = string> = Partial<Record<K, readonly [domain: string, suffix: string]>>;

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
export const isEntityId = (value: unknown): value is string => typeof value === 'string' && ENTITY_ID.test(value);
export const domainOf = (id: string) => id.slice(0, Math.max(0, id.indexOf('.')));

const isNone = (value: unknown) => value === null || value === false || (typeof value === 'string' && /^(?:none|null)?$/i.test(value.trim()));

/**
 * Checks an `entities:` block as written in YAML. A typo in a key or a value that is not an entity
 * id is a mistake worth hearing about, so both throw with the path to it; `none` becomes ''.
 */
export function readEntities<K extends string>(value: unknown, keys: readonly K[], path: string): EntityMap<K> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must list entities by name, for example ${path}:\n  ${keys[0]}: ${exampleId(keys[0])}`);
  const out: EntityMap<K> = {};
  for (const [key, id] of Object.entries(value)) {
    if (!(keys as readonly string[]).includes(key)) throw new Error(`${path}.${key} is not something this card can use. Choose from: ${keys.join(', ')}`);
    if (isNone(id)) { out[key as K] = ''; continue; }
    if (!isEntityId(id)) throw new Error(`${path}.${key} must be an entity id such as ${exampleId(key)}, not ${JSON.stringify(id)}`);
    out[key as K] = id;
  }
  return out;
}
const exampleId = (key: string) => `sensor.my_${key}`;

/** The ids a naming convention gives for `prefix`, with the entities written in YAML on top. */
export function resolveEntities<K extends string, O extends string = K>(spec: EntitySpec<K>, prefix?: string, overrides?: EntityMap<O>): EntityMap<K | O> {
  const out: EntityMap<K | O> = {};
  if (prefix) for (const [key, [domain, suffix]] of Object.entries(spec) as [K, readonly [string, string]][]) out[key] = `${domain}.${prefix}_${suffix}`;
  return { ...out, ...overrides };
}

/** `over` on top of `base`: what the YAML sets replaces what was found, key by key. */
export function mergeEntities<K extends string>(base?: EntityMap<K>, over?: EntityMap<K>): EntityMap<K> | undefined {
  return base || over ? { ...base, ...over } : undefined;
}
