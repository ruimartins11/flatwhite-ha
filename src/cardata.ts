import type { Hass } from './types';
import { hasCar, type CarKey, type TeslaConfig } from './tesla';

/**
 * BMW CarData (a HACS integration for BMW's CarData API) names its entities after the car and the
 * data BMW sends, and keeps the list of which entity is which to itself: its own card asks it over
 * the websocket. Flatwhite asks the same way, once per connection (and every ten minutes after,
 * because an entity only appears once the car has reported it), and only when the integration has
 * entities, so nobody else's Home Assistant is asked anything.
 */
export interface CardataVehicle { vin?: string; device_id?: string; name?: string; entities?: Record<string, string> }

const REFRESH_MS = 10 * 60 * 1000, RETRY_MS = 60 * 1000;
let asked: { owner: unknown; at: number; vehicles?: CardataVehicle[]; loading?: boolean } | undefined;

/** The cars the integration listed on this connection; undefined until it has answered. */
export function cardataVehicles(hass: Hass): CardataVehicle[] | undefined { return asked && asked.owner === (hass.connection || hass.callWS) ? asked.vehicles : undefined; }

/** Whether the integration has entities. Checked again only when the registry is replaced, not on every update. */
let registry: { entities: unknown; has: boolean } | undefined;
function hasCardata(hass: Hass) {
  if (!registry || registry.entities !== hass.entities) registry = { entities: hass.entities, has: Object.values(hass.entities || {}).some((entry) => entry?.platform === 'cardata') };
  return registry.has;
}

/** `onReady` runs when the list arrives or changes. */
export function loadCardata(hass: Hass, onReady: () => void) {
  if (!hass.callWS || !hasCardata(hass)) return;
  const owner = hass.connection || hass.callWS;
  if (!asked || asked.owner !== owner) asked = { owner, at: 0 };
  const mine = asked;
  if (mine.loading || Date.now() - mine.at < (mine.vehicles ? REFRESH_MS : RETRY_MS)) return;
  mine.loading = true;
  mine.at = Date.now();
  hass.callWS({ type: 'cardata/vehicle_cards' })
    .then((response) => {
      const vehicles = (Array.isArray(response?.vehicles) ? response.vehicles : []) as CardataVehicle[];
      const changed = JSON.stringify(vehicles) !== JSON.stringify(mine.vehicles);
      mine.vehicles = vehicles;
      if (changed) onReady();
    })
    // An older version of the integration has no such command: the car can still be mapped by hand.
    .catch(() => {})
    .finally(() => { mine.loading = false; });
}

/**
 * A car for the card from what the integration lists for it. It reports what BMW sends, so there are readings
 * and nothing to press: the card shows the battery, range, charging, cable, doors and where the car is.
 */
export function cardataCar(vehicle: CardataVehicle, hass: Hass): TeslaConfig | undefined {
  const listed = vehicle.entities || {};
  // BMW sends a fuel range only for a car that has a tank, and a battery level only for one that has a battery: with both it is a plug-in hybrid
  // (the card shows the two ranges and their total), with a tank alone a combustion car. What drives the car then follows from what is mapped.
  const tank = !!listed.range_fuel;
  // The arc is the battery, so a hybrid's range beside it is the electric one; a car that only sent a total shows that.
  // The target charge and the charging power are not in that list, but they sit on the same device under BMW's own titles.
  const own = (suffix: string) => Object.entries(hass.entities || {}).find(([id, entry]) => entry?.platform === 'cardata' && entry.device_id === vehicle.device_id && id.endsWith(suffix))?.[0];
  const all: Partial<Record<CarKey, string | undefined>> = {
    level: listed.soc, range: tank && !listed.soc ? undefined : listed.range_electric || listed.range_total,
    fuel_range: listed.range_fuel, fuel_level: tank ? listed.fuel_level : undefined,
    charging: listed.charging_state, plugged: listed.connector_state,
    doors: listed.doors_lock, moving: listed.motion_state, location: listed.device_tracker, image: listed.image,
    limit: own('_battery_ev_target_state_of_charge'), power: own('_battery_ev_charging_power'),
  };
  const entities = Object.fromEntries(Object.entries(all).filter(([, id]) => !!id)) as Partial<Record<CarKey, string>>;
  if (!hasCar({ make: 'generic', entities })) return undefined;
  return { make: 'generic', device: vehicle.device_id, name: vehicle.name, entities };
}
