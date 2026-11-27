// Player settings and the local (offline) profile, persisted in localStorage.
// NOTE: this is a local profile only. Online accounts are not implemented (see DEVELOPMENT_STATUS.md).

export type Realism = 'arcade' | 'realistic' | 'simulator';
export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  fov: number;
  volume: number;
  realism: Realism;
  quality: Quality;
  showFps: boolean;
}

export interface Profile {
  callsign: string;
  kills: number;
  deaths: number;
  aircraftKills: number;
  tankKills: number;
  missionsWon: number;
  missionsPlayed: number;
}

const DEFAULT_SETTINGS: Settings = { sensitivity: 0.12, invertY: false, fov: 75, volume: 0.8, realism: 'realistic', quality: 'high', showFps: false };
const DEFAULT_PROFILE: Profile = { callsign: 'Kapral', kills: 0, deaths: 0, aircraftKills: 0, tankKills: 0, missionsWon: 0, missionsPlayed: 0 };

function load<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { ...fallback };
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return { ...fallback };
  }
}

function save(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode) - settings simply won't persist */
  }
}

export const settings: Settings = load('ww2.settings', DEFAULT_SETTINGS);
export const profile: Profile = load('ww2.profile', DEFAULT_PROFILE);

export const saveSettings = (): void => save('ww2.settings', settings);
export const saveProfile = (): void => save('ww2.profile', profile);
