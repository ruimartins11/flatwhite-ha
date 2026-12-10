import { domainOf } from './entities';

/**
 * How cars describe themselves, whichever integration reports it: Tesla's charging words, the text
 * other makes use ("Fully charged", "plugged_in"), or a plain on / off sensor. The card asks these
 * functions instead of assuming a make, so a car only has to say which entity is which.
 */
export type ChargeState = 'charging' | 'complete' | 'stopped' | 'disconnected' | '';
/** `tesla` and `stellantis` name the two integrations Flatwhite finds on its own; `generic` is any car described by its entities. */
export type CarMake = 'tesla' | 'stellantis' | 'generic';

/** What drives the car: `ev` has a battery, `phev` a battery and a tank, `ice` a tank only. */
export type Drivetrain = 'ev' | 'phev' | 'ice';
const DRIVETRAINS: readonly string[] = ['ev', 'phev', 'ice'];
/** A `drivetrain` setting, in any case ("PHEV"). Throws with its path when it isn't one of the three; empty is no setting. */
export function readDrivetrain(value: unknown, path: string): Drivetrain | undefined {
  if (value == null) return undefined;
  const drivetrain = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!DRIVETRAINS.includes(drivetrain)) throw new Error(`${path} must be ev, phev or ice`);
  return drivetrain as Drivetrain;
}

/** "Fully charged", "fully_charged" and "fullyCharged" read the same. */
export const words = (state?: string) => (state ?? '').toLowerCase().replace(/[\s_-]+/g, '');
export const known = (state?: string) => !!state && state !== 'unknown' && state !== 'unavailable';

const CHARGING = new Set(['charging', 'starting', 'initialization', 'inprogress', 'chargingactive']);
const COMPLETE = new Set(['complete', 'completed', 'fullycharged', 'finished', 'finishedfullycharged', 'chargecomplete', 'targetreached', 'full']);
const STOPPED = new Set(['stopped', 'paused', 'chargingpaused', 'plugged', 'pluggedin', 'connected', 'ready', 'readyforcharging', 'waiting', 'waitingforcharging', 'suspended']);
const DISCONNECTED = new Set(['disconnected', 'unplugged', 'notconnected', 'notplugged', 'nopower']);

/** Whether a plug or connection entity says the cable is in: on / off, or the words cars use. */
export function pluggedIn(state?: string): boolean | undefined {
  const s = words(state);
  if (['on', 'connected', 'plugged', 'pluggedin', 'true'].includes(s)) return true;
  if (['off', 'disconnected', 'unplugged', 'notconnected', 'notplugged', 'false'].includes(s)) return false;
  return undefined;
}

/**
 * One charging vocabulary for every car. The charging entity can be a binary sensor or text; the
 * plug entity settles what an "off", a "not charging" or an unfamiliar word leaves open, and a plug
 * that says the cable is out wins over words that don't mention the cable. `make` is kept for
 * callers: the words decide, not the make.
 */
export function chargeState(_make: CarMake, state: (key: 'charging' | 'plugged') => string | undefined, level?: number, limit?: number): ChargeState {
  const charging = words(state('charging'));
  if (charging === 'on' || CHARGING.has(charging)) return 'charging';
  // Read only now: a car that says it is charging doesn't need its plug, and asking for it can mark the card as old data.
  const plug = pluggedIn(state('plugged'));
  if (plug === false || DISCONNECTED.has(charging)) return 'disconnected';
  if (COMPLETE.has(charging)) return 'complete';
  if (STOPPED.has(charging)) return 'stopped';
  if (plug !== true) return '';
  return level !== undefined && level >= (limit ?? 100) - 1 ? 'complete' : 'stopped';
}

/**
 * Whether an entity says the car is locked: a lock, a lock-like switch, or a binary sensor in which
 * off means closed (doors). Undefined while it doesn't report.
 */
export function lockedBy(id: string | undefined, state?: string): boolean | undefined {
  // BMW sends UNKNOWN and INVALID in capitals, which Home Assistant keeps as the reading.
  if (!id || !known(state) || ['unknown', 'invalid'].includes(words(state))) return undefined;
  switch (domainOf(id)) {
    case 'lock': return state === 'locked';
    case 'binary_sensor': return state === 'off';
    case 'switch': case 'input_boolean': return state === 'on';
    default: return ['locked', 'secured', 'closed'].includes(words(state));
  }
}

/** Whether a switch-like entity is on for the thing it controls: climate running, charge port open, sentry armed. */
export function isOn(id: string | undefined, state?: string): boolean {
  if (!id || !known(state)) return false;
  switch (domainOf(id)) {
    case 'climate': return state !== 'off';
    case 'cover': return state === 'open';
    case 'lock': return state === 'unlocked' || state === 'open';
    default: return state === 'on';
  }
}

export type Service = [domain: string, service: string];
/** What turns a switch-like entity on or off, by the kind of entity it is. */
export function flipService(id: string, on: boolean): Service {
  switch (domainOf(id)) {
    case 'cover': return ['cover', on ? 'open_cover' : 'close_cover'];
    case 'lock': return ['lock', on ? 'unlock' : 'lock'];
    default: return [domainOf(id), on ? 'turn_on' : 'turn_off'];
  }
}
/** What locks or unlocks the car through a lock, or through a switch that is on while locked. */
export function lockService(id: string, lock: boolean): Service {
  return domainOf(id) === 'lock' ? ['lock', lock ? 'lock' : 'unlock'] : [domainOf(id), lock ? 'turn_on' : 'turn_off'];
}
/** What opens something that only opens (a frunk, a boot): a cover, a button, a latch. */
export function openService(id: string): Service {
  switch (domainOf(id)) {
    case 'cover': return ['cover', 'open_cover'];
    case 'lock': return ['lock', 'open'];
    case 'button': case 'input_button': return [domainOf(id), 'press'];
    default: return [domainOf(id), 'turn_on'];
  }
}
/** What triggers a one-shot action (flash the lights, sound the horn): usually a button. */
export function triggerService(id: string): Service {
  const domain = domainOf(id);
  return domain === 'button' || domain === 'input_button' ? [domain, 'press'] : [domain, 'turn_on'];
}
