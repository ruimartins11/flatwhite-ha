/** HA unique IDs use serial_number + entity-description key. Bind only to the
 * selected switch's device; friendly names and translated entity IDs can vary. */
export interface RegistryItem {
  entity_id: string;
  device_id?: string | null;
  unique_id?: string | null;
  disabled_by?: string | null;
}
const SPECS = {
  steamPower: ["switch", "steam_boiler", ["steam_boiler_enable", "steam_boiler"]],
  steamLevel: ["select", "steam_level", ["steam_temp_select", "steam_level"]],
  coffeeTarget: ["number", "coffee_target_temperature", ["coffee_temp", "coffee_target_temperature"]],
  coffeeReady: ["sensor", "coffee_boiler_ready_time", ["coffee_boiler_ready_time"]],
  steamReady: ["sensor", "steam_boiler_ready_time", ["steam_boiler_ready_time"]],
  brewing: ["binary_sensor", "brewing_active", ["brew_active", "brewing_active"]],
  brewStart: ["sensor", "brewing_start_time", ["brewing_start_time"]],
  water: ["binary_sensor", "water_tank_empty", ["water_tank", "water_tank_empty"]],
  shots: ["sensor", "total_coffees_made", ["drink_stats_coffee", "total_coffees_made"]],
} as const;
export type BindingName = keyof typeof SPECS;
/** The names a YAML `entities:` block uses for each of them. */
export const BINDING_KEYS = {
  steam_power: "steamPower", steam_level: "steamLevel", coffee_target: "coffeeTarget", coffee_ready: "coffeeReady", steam_ready: "steamReady",
  brewing: "brewing", brew_start: "brewStart", water: "water", shots: "shots",
} as const satisfies Record<string, BindingName>;
export type CoffeeKey = keyof typeof BINDING_KEYS;
export function resolveBindings(powerId: string, deviceId: string | null | undefined, registry: readonly RegistryItem[]) {
  const prefix = powerId.split(".").slice(1).join(".");
  const result = {} as Record<BindingName, string>;
  for (const name of Object.keys(SPECS) as BindingName[]) {
    const [domain, suffix, keys] = SPECS[name];
    const matches = deviceId ? registry.filter(e => e.device_id === deviceId && !e.disabled_by && e.entity_id.startsWith(domain + ".") && keys.some(key => e.unique_id?.endsWith("_" + key))) : [];
    // Never choose arbitrarily between ambiguous registry entries.
    const fallback = prefix ? `${domain}.${prefix}_${suffix}` : "";
    const fallbackEntry = registry.find(e => e.entity_id === fallback);
    const fallbackAllowed = !fallbackEntry || (!fallbackEntry.disabled_by && (!deviceId || fallbackEntry.device_id === deviceId));
    result[name] = matches.length === 1 ? matches[0]!.entity_id : matches.length > 1 || !fallbackAllowed ? "" : fallback;
  }
  return result;
}
