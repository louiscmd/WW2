// Player settings, key bindings, realism options and the local save (profile, customisation, campaign).
// Local data lives in localStorage; when signed in, src/online/ syncs the same records to Supabase.

export type Realism = 'arcade' | 'realistic' | 'simulator';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Density = 'low' | 'medium' | 'high' | 'ultra';

export interface RealismOptions {
  /** Which enemies get HUD markers. */
  enemyMarkers: 'all' | 'detected' | 'none';
  friendlyMarkers: boolean;
  crosshair: boolean;
  flightAssists: 'full' | 'partial' | 'none';
  /** Damage severity multiplier for the player. */
  damage: 'forgiving' | 'component' | 'severe';
  hud: 'full' | 'minimal';
  /** Tank gun automatically compensates for drop. */
  autoRange: boolean;
}

export const REALISM_PRESETS: Record<Realism, RealismOptions> = {
  arcade: { enemyMarkers: 'all', friendlyMarkers: true, crosshair: true, flightAssists: 'full', damage: 'forgiving', hud: 'full', autoRange: true },
  realistic: { enemyMarkers: 'detected', friendlyMarkers: true, crosshair: true, flightAssists: 'partial', damage: 'component', hud: 'full', autoRange: false },
  simulator: { enemyMarkers: 'none', friendlyMarkers: false, crosshair: false, flightAssists: 'none', damage: 'severe', hud: 'minimal', autoRange: false },
};

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'prone' | 'sprint' | 'reload' | 'interact' | 'map' | 'bandage' | 'heal'
  | 'grenade' | 'drop' | 'fireMode' | 'thirdPerson' | 'slot1' | 'slot2' | 'slot3' | 'slot4' | 'slot5' | 'slot6' | 'scoreboard' | 'camera'
  | 'throttleUp' | 'throttleDown' | 'yawLeft' | 'yawRight' | 'gear' | 'flaps' | 'bomb' | 'engine' | 'brakes' | 'diveBrakes' | 'mg';

export const DEFAULT_BINDINGS: Record<Action, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'ControlLeft', prone: 'KeyZ', sprint: 'ShiftLeft',
  reload: 'KeyR', interact: 'KeyF', map: 'KeyM', bandage: 'KeyB', heal: 'KeyH', grenade: 'KeyG', drop: 'KeyX', fireMode: 'KeyN', thirdPerson: 'KeyV',
  slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3', slot4: 'Digit4', slot5: 'Digit5', slot6: 'Digit6', scoreboard: 'Tab', camera: 'KeyC',
  throttleUp: 'ShiftLeft', throttleDown: 'ControlLeft', yawLeft: 'KeyQ', yawRight: 'KeyE', gear: 'KeyG', flaps: 'KeyV', bomb: 'KeyB',
  engine: 'KeyI', brakes: 'KeyX', diveBrakes: 'KeyN', mg: 'Space',
};

/** Actions grouped by what the player controls; a key may be reused across groups but not within one. */
export const ACTION_GROUPS: { name: string; actions: Action[] }[] = [
  { name: 'Infantry', actions: ['forward', 'back', 'left', 'right', 'jump', 'crouch', 'prone', 'sprint', 'reload', 'interact', 'heal', 'bandage', 'grenade', 'drop', 'fireMode', 'map', 'thirdPerson', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6'] },
  { name: 'Tank', actions: ['forward', 'back', 'left', 'right', 'mg', 'camera', 'interact', 'map', 'slot1', 'slot2'] },
  { name: 'Aircraft', actions: ['forward', 'back', 'left', 'right', 'yawLeft', 'yawRight', 'throttleUp', 'throttleDown', 'engine', 'gear', 'flaps', 'brakes', 'diveBrakes', 'bomb', 'mg', 'camera', 'interact', 'map'] },
];

/** Actions in the same group bound to the same key. */
export function bindingConflicts(): { group: string; key: string; actions: Action[] }[] {
  const out: { group: string; key: string; actions: Action[] }[] = [];
  for (const g of ACTION_GROUPS) {
    const by = new Map<string, Action[]>();
    for (const a of g.actions) {
      const k = key(a);
      by.set(k, [...(by.get(k) ?? []), a]);
    }
    for (const [k, list] of by) if (list.length > 1) out.push({ group: g.name, key: k, actions: list });
  }
  return out;
}

/** Fixed keys that cannot be rebound (shown in the key binding list). */
export const FIXED_KEYS: { key: string; label: string }[] = [
  { key: 'F10', label: 'Fullscreen on / off' },
  { key: 'Esc', label: 'Pause / release the mouse' },
];

/** Display name for a key code ("KeyF" -> "F", "ControlLeft" -> "Ctrl"). */
export function codeName(c: string): string {
  if (c.startsWith('Key')) return c.slice(3);
  if (c.startsWith('Digit')) return c.slice(5);
  if (c.startsWith('Mouse')) return ['LMB', 'MMB', 'RMB', 'Mouse 4', 'Mouse 5'][Number(c.slice(5))] ?? c;
  return c.replace('Left', ' (left)').replace('Right', ' (right)').replace('Control', 'Ctrl').replace('Arrow', 'Arrow ');
}

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', jump: 'Jump', crouch: 'Crouch', prone: 'Prone (lie down)', sprint: 'Sprint',
  reload: 'Reload', interact: 'Interact / enter / exit', map: 'Tactical map', bandage: 'Bandage', heal: 'Treat comrade / repair',
  grenade: 'Throw grenade', drop: 'Drop item in hand', fireMode: 'Fire mode (rate, sight range)', thirdPerson: 'Third person', slot1: 'Inventory slot 1', slot2: 'Inventory slot 2', slot3: 'Inventory slot 3',
  slot4: 'Inventory slot 4', slot5: 'Inventory slot 5', slot6: 'Inventory slot 6', scoreboard: 'Mission status', camera: 'Vehicle camera',
  throttleUp: 'Throttle up', throttleDown: 'Throttle down', yawLeft: 'Rudder left', yawRight: 'Rudder right', gear: 'Landing gear',
  flaps: 'Flaps', bomb: 'Drop bomb', engine: 'Start / stop engine', brakes: 'Wheel brakes', diveBrakes: 'Dive brakes', mg: 'Vehicle machine gun',
};

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  fov: number;
  volume: number;
  realism: Realism;
  realismOptions: RealismOptions;
  quality: Quality;
  aiDensity: Density;
  showFps: boolean;
  crouchToggle: boolean;
  bindings: Record<Action, string>;
}

export interface Profile {
  callsign: string;
  kills: number;
  deaths: number;
  aircraftKills: number;
  tankKills: number;
  missionsWon: number;
  missionsPlayed: number;
  playtimeS: number;
  aircraftFlown: string[];
  vehiclesUsed: string[];
  /** Coins to spend (src/game/coins.ts). */
  coins: number;
  /** Every coin ever earned (never goes down when the shop opens). */
  lifetimeCoins: number;
  /**
   * Rewards granted from the server (the owner writes them into the cloud profile, coins already added):
   * shown once as a pop-up in the main menu, then removed.
   */
  rewards?: Reward[];
  /** Ids of rewards already collected, so a cloud copy never shows them again. */
  collectedRewards?: string[];
  /** Total of admin-granted coins already added (profiles.granted_coins in the cloud). */
  grantsApplied?: number;
}

export interface Reward {
  id: string;
  title: string;
  text: string;
  coins: number;
}

export interface SoldierLook {
  uniform: number;
  headgear: number;
  equipment: { pack: boolean; breadBag: boolean; gasMask: boolean; medBag: boolean };
  face: number;
}

export interface Customization {
  faction: number;
  infantryClass: number;
  soldier: Record<number, SoldierLook>;
  aircraft: string;
  aircraftPaint: Record<string, number>;
  tank: string;
  tankCamo: Record<string, number>;
  /** Preferred primary weapon per "faction:class". */
  weapons: Record<string, string>;
  /** Aircraft loadout: fuel fraction and whether bombs are carried. */
  aircraftLoadout: Record<string, { fuel: number; bombs: boolean }>;
  /** Tank ammunition mix: 0 standard, 1 more AP, 2 more HE. */
  tankAmmo: Record<string, number>;
  /** What the main menu shows: the soldier, the aircraft or the tank. */
  showcase: 'soldier' | 'aircraft' | 'tank';
}

export interface CampaignSave {
  /** Completed mission ids per campaign id. */
  completed: Record<string, string[]>;
  difficulty: Realism;
  lastPlayed: string | null;
}

const DEFAULT_LOOK = (): SoldierLook => ({ uniform: 0, headgear: 0, equipment: { pack: true, breadBag: true, gasMask: true, medBag: false }, face: 0 });

const DEFAULT_SETTINGS: Settings = {
  sensitivity: 0.12, invertY: false, fov: 75, volume: 0.8, realism: 'realistic', realismOptions: { ...REALISM_PRESETS.realistic },
  quality: 'high', aiDensity: 'medium', showFps: false, crouchToggle: true, bindings: { ...DEFAULT_BINDINGS },
};
const DEFAULT_PROFILE: Profile = {
  callsign: 'Kapral', kills: 0, deaths: 0, aircraftKills: 0, tankKills: 0, missionsWon: 0, missionsPlayed: 0, playtimeS: 0, aircraftFlown: [], vehiclesUsed: [], coins: 0, lifetimeCoins: 0,
};
const DEFAULT_CUSTOM: Customization = {
  faction: 1, infantryClass: 0, soldier: { 1: DEFAULT_LOOK(), 2: DEFAULT_LOOK() }, aircraft: 'pzl_p11c', aircraftPaint: {}, tank: '7tp', tankCamo: {},
  weapons: {}, aircraftLoadout: {}, tankAmmo: {}, showcase: 'soldier',
};
const DEFAULT_CAMPAIGN: CampaignSave = { completed: {}, difficulty: 'realistic', lastPlayed: null };

/** A fresh copy of a save kind's defaults (used when a different account takes over this browser). */
export function defaultSave(kind: 'settings' | 'profile' | 'custom' | 'campaign'): object {
  const d = { settings: DEFAULT_SETTINGS, profile: DEFAULT_PROFILE, custom: DEFAULT_CUSTOM, campaign: DEFAULT_CAMPAIGN }[kind];
  return structuredClone(d);
}

function load<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    const parsed = JSON.parse(raw) as Partial<T>;
    return { ...structuredClone(fallback), ...parsed };
  } catch {
    return structuredClone(fallback);
  }
}

function save(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode) - data simply won't persist */
  }
}

export const settings: Settings = load('ww2.settings', DEFAULT_SETTINGS);
// Older saves: fill new fields.
settings.bindings = { ...DEFAULT_BINDINGS, ...(settings.bindings ?? {}) };
settings.realismOptions = { ...REALISM_PRESETS[settings.realism ?? 'realistic'], ...(settings.realismOptions ?? {}) };
if (!['low', 'medium', 'high', 'ultra'].includes(settings.quality)) settings.quality = 'high';
if (!settings.aiDensity) settings.aiDensity = 'medium';
// Older saves had an automatic-fullscreen option; fullscreen is now only F10.
delete (settings as unknown as Record<string, unknown>).fullscreen;

/** Sanity ceiling for a stored coin balance (corrupt or edited saves). */
export const MAX_COIN_BALANCE = 10_000_000;

/** A clean coin count from whatever a save holds. */
export function sanitizeCoins(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_COIN_BALANCE, Math.floor(n));
}

/** Older saves have no coins: start at zero; the lifetime total is never below the balance. */
export function migrateProfileCoins(p: { coins?: unknown; lifetimeCoins?: unknown }): void {
  p.coins = sanitizeCoins(p.coins);
  p.lifetimeCoins = Math.max(p.coins as number, sanitizeCoins(p.lifetimeCoins));
}

export const profile: Profile = load('ww2.profile', DEFAULT_PROFILE);
migrateProfileCoins(profile);
export const customization: Customization = load('ww2.custom', DEFAULT_CUSTOM);
for (const f of [1, 2]) customization.soldier[f] = { ...DEFAULT_LOOK(), ...(customization.soldier[f] ?? {}) };
export const campaignSave: CampaignSave = load('ww2.campaign', DEFAULT_CAMPAIGN);

type Listener = (what: 'settings' | 'profile' | 'custom' | 'campaign') => void;
const listeners: Listener[] = [];
/** Online sync registers here to push local changes to the cloud. */
export const onSaved = (l: Listener): void => {
  listeners.push(l);
};
const emit = (w: Parameters<Listener>[0]): void => listeners.forEach((l) => l(w));

export const saveSettings = (): void => {
  save('ww2.settings', settings);
  emit('settings');
};
export const saveProfile = (): void => {
  save('ww2.profile', profile);
  emit('profile');
};
export const saveCustomization = (): void => {
  save('ww2.custom', customization);
  emit('custom');
};
export const saveCampaign = (): void => {
  save('ww2.campaign', campaignSave);
  emit('campaign');
};

export function applyRealismPreset(r: Realism): void {
  settings.realism = r;
  settings.realismOptions = { ...REALISM_PRESETS[r] };
}

export const key = (a: Action): string => settings.bindings[a] ?? DEFAULT_BINDINGS[a];

/** Human-readable key name for prompts ("PRESS F"). */
export function keyName(a: Action): string {
  return codeName(key(a)).replace(' (left)', '').replace(' (right)', '');
}
