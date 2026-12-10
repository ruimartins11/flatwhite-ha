import { CAR_KEYS, hasCar, type CarKey, type TeslaConfig } from './tesla';
import { mergeEntities, readEntities, type EntityMap } from './entities';
import type { CarMake, Drivetrain } from './car-state';
import { readDrivetrain } from './car-state';
import type { Hass } from './types';

/**
 * A car as written in the YAML, under `car:` (one) or `cars:` (a list).
 *
 * - `device` alone chooses one of the cars Flatwhite found (the one shown first).
 * - `entities` describes the car yourself, so any make works; with a `device` too it adjusts the entities found for that car.
 * - `prefix` is the Tesla way of naming a car: every entity follows from it.
 */
export interface CarSelection {
  device?: string;
  prefix?: string;
  name?: string;
  /** A picture of the car: a URL, or the name of a file in the photos folder. */
  photo?: string;
  /** `ev`, `phev` or `ice`. Without it, it follows from what is mapped: a battery and a tank is a `phev`. */
  drivetrain?: Drivetrain;
  entities?: EntityMap<CarKey>;
  charger?: string;
  chargers?: Record<string, string>;
}
export interface UserCars { car?: CarSelection; cars?: CarSelection[]; }

const TEXT = ['device', 'prefix', 'name', 'photo', 'charger'] as const;

function readCar(value: unknown, path: string): CarSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must describe a car, for example ${path}: { device: <Home Assistant device ID> } or ${path}: { entities: { level: sensor.my_car_battery, range: sensor.my_car_range } }`);
  const v = value as Record<string, unknown>;
  for (const key of TEXT) {
    if (v[key] == null) continue;
    if (typeof v[key] !== 'string' || !(v[key] as string).trim()) throw new Error(key === 'device' ? `${path}.device must be a Home Assistant device ID` : `${path}.${key} must be text`);
  }
  const entities = readEntities(v.entities, CAR_KEYS, `${path}.entities`);
  const car: CarSelection = { entities };
  for (const key of TEXT) if (v[key] != null) car[key] = (v[key] as string).trim();
  const drivetrain = readDrivetrain(v.drivetrain, `${path}.drivetrain`);
  if (drivetrain) car.drivetrain = drivetrain;
  if (v.chargers != null) {
    if (!v.chargers || typeof v.chargers !== 'object' || Object.values(v.chargers).some(id => typeof id !== 'string')) throw new Error(`${path}.chargers must map car device IDs to power sensors`);
    car.chargers = { ...(v.chargers as Record<string, string>) };
  }
  if (!car.device && !car.prefix && !entities) throw new Error(`${path}.device must be a Home Assistant device ID, or describe the car with ${path}.entities`);
  if (!car.device && !car.prefix && !hasCar({ make: 'generic', entities })) throw new Error(`${path}.entities needs at least level or range (or fuel_level / fuel_range for a car with a tank): that is what makes it a car`);
  return car;
}

/** Checks the `car` and `cars` settings of the dashboard card. Throws with the path to the first mistake. A key left empty (`car:` with its lines commented out) is no setting. */
export function readCars(config: { car?: unknown; cars?: unknown }): UserCars {
  const out: UserCars = {};
  if (config.car != null) out.car = readCar(config.car, 'car');
  if (config.cars != null) {
    if (!Array.isArray(config.cars)) throw new Error('cars must be a list of cars');
    out.cars = config.cars.map((car, i) => readCar(car, `cars[${i}]`));
  }
  return out;
}

const makeOf = (item: CarSelection): CarMake => (item.prefix ? 'tesla' : 'generic');

/** The car a `car` / `cars` entry stands for: what was found for its device (if any), with the YAML on top. */
function describe(item: CarSelection, found?: TeslaConfig): TeslaConfig {
  const car: TeslaConfig = found ? { ...found } : { device: item.device, make: makeOf(item), prefix: item.prefix };
  if (item.name !== undefined) car.name = item.name;
  if (item.photo) car.photo = item.photo;
  if (item.drivetrain) car.drivetrain = item.drivetrain;
  if (item.charger) car.charger = item.charger;
  const entities = mergeEntities(found?.entities, item.entities);
  if (entities) car.entities = entities;
  return car;
}

export interface ResolvedCars {
  config?: TeslaConfig;
  /** The YAML named the cars itself, so where they live is theirs to work out rather than discovery's. */
  explicit: boolean;
}

/**
 * Turns the YAML's `car` / `cars` and the cars discovery found into the car card's configuration.
 * Null when the YAML says nothing about cars (discovery decides); `config` is undefined when it asks for
 * a car that doesn't exist, in which case there is no car card rather than a different car.
 */
export function resolveCars(user: UserCars, found: TeslaConfig[]): ResolvedCars | null {
  const items = user.cars ?? (user.car && !user.car.device ? [user.car] : undefined);
  if (items) {
    const cars = items
      .map(item => {
        const base = item.device ? found.find(v => v.device === item.device) : undefined;
        return item.device && !base && !item.entities && !item.prefix ? undefined : describe(item, base);
      })
      .filter((car): car is TeslaConfig => !!car && hasCar(car));
    const first = (user.car?.device ? cars.find(car => car.device === user.car!.device) : undefined) ?? cars[0];
    return { config: first && { ...first, ...(cars.length > 1 ? { vehicles: cars } : {}) }, explicit: true };
  }
  if (user.car?.device) {
    const base = found.find(v => v.device === user.car!.device);
    if (!base && !user.car.entities && !user.car.prefix) return { explicit: false };
    const selected = describe(user.car, base);
    const cars = base ? found.map(v => (v === base ? selected : v)) : [selected];
    return { config: { ...selected, ...(cars.length > 1 ? { vehicles: cars } : {}) }, explicit: !base };
  }
  return null;
}

/** The area a car lives in, from where its battery entity sits. An area the YAML excludes is no place for it, as for a car that was found. */
export function carArea(hass: Hass, car?: TeslaConfig, exclude: readonly string[] = []): string | undefined {
  const id = car?.entities?.level || car?.entities?.range || (car?.prefix ? `sensor.${car.prefix}_battery_range` : undefined);
  const entry = id ? hass.entities?.[id] : undefined;
  const area = entry?.area_id || hass.devices?.[entry?.device_id]?.area_id;
  return area && hass.areas?.[area] && !exclude.includes(area) ? area : undefined;
}
