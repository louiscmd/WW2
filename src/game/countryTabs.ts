// Infantry mode grouped by country: one tab per playable nation (Germany is the usual enemy, picked inside a
// battle, not a tab of its own). Each tab lists the battles of that nation, or the planned ones ("Coming soon")
// from the battle library. Data and helpers only; the menu draws them (ui/menus.ts).
import type { CountryId } from '../sim/countries';
import { scenarioNations } from '../sim/nations';
import { Faction } from '../sim/ballistics';
import { BATTLES } from './battles';
import type { ScenarioDef } from './scenarios';

export interface CountryTab {
  id: CountryId;
  /** Planned battles in build order: a battle-library id and the name shown on its card. */
  planned: { battle: string; name: string }[];
}

/** Owner's plan: about five infantry maps per country; the USA starts with Omaha Beach. */
export const COUNTRY_TABS: CountryTab[] = [
  { id: 'PL', planned: [] },
  { id: 'SU', planned: [
    { battle: 'moscow', name: 'Battle of Moscow' }, { battle: 'stalingrad', name: 'Stalingrad' }, { battle: 'kursk', name: 'Kursk' },
    { battle: 'bagration', name: 'Operation Bagration' }, { battle: 'berlin', name: 'Battle of Berlin' },
  ] },
  { id: 'US', planned: [
    { battle: 'd-day', name: 'Omaha Beach (D-Day)' }, { battle: 'bulge', name: 'Battle of the Bulge' }, { battle: 'guadalcanal', name: 'Guadalcanal' },
    { battle: 'iwo-jima', name: 'Iwo Jima' }, { battle: 'okinawa', name: 'Okinawa' }, { battle: 'tarawa', name: 'Tarawa' },
  ] },
  { id: 'UK', planned: [
    { battle: 'dunkirk', name: 'Dunkirk' }, { battle: 'el-alamein', name: 'El Alamein' }, { battle: 'd-day', name: 'Gold and Sword Beaches (D-Day)' },
    { battle: 'market-garden', name: 'Arnhem (Market Garden)' }, { battle: 'monte-cassino', name: 'Monte Cassino' },
  ] },
  { id: 'JP', planned: [
    { battle: 'tarawa', name: 'Tarawa' }, { battle: 'guadalcanal', name: 'Guadalcanal' }, { battle: 'iwo-jima', name: 'Iwo Jima' }, { battle: 'okinawa', name: 'Okinawa' },
  ] },
];

/**
 * Battles left out of the Infantry and Multiplayer lists (owner, 11 Dec 2026: about five maps per country, so the
 * player has a choice without being overloaded). Their code stays, and their Story Mode missions and cards still work.
 */
export const HIDDEN_FROM_INFANTRY = new Set(['westerplatte', 'battle-bzura-crossing', 'battle-jordanow', 'battle-tomaszow']);

/** Infantry battles the menus offer; engine test battles only when `showTests` (development build). */
export const infantryBattles = (list: ScenarioDef[], showTests: boolean): ScenarioDef[] =>
  list.filter((x) => x.mode === 'infantry' && !HIDDEN_FROM_INFANTRY.has(x.id) && (!x.test || showTests));

/**
 * Battles shown under a country's tab: the infantry scenarios where that nation plays either team (Japan is the
 * Axis team at Iwo Jima, the US the Allied one: the battle shows under both). Germany has no tab of its own.
 */
export const tabScenarios = (id: CountryId, list: ScenarioDef[]): ScenarioDef[] =>
  list.filter((s) => {
    const n = scenarioNations(s);
    return s.mode === 'infantry' && (n[Faction.Poland] === id || n[Faction.Germany] === id);
  });

/**
 * A planned battle with its library entry (dates, history). One already playable in this tab (its library entry lists
 * a battle among `shown`) is no longer "coming soon" and is left out.
 */
export const plannedBattles = (tab: CountryTab, shown: ScenarioDef[] = []) => tab.planned
  .map((p) => ({ ...p, def: BATTLES.find((b) => b.id === p.battle) }))
  .filter((p) => !p.def?.battles?.some((id) => shown.some((s) => s.id === id)));

const TAB_KEY = 'ww2-infantry-tab';

/** The player's last country tab (Poland the first time, or when storage is unavailable). */
export function loadCountryTab(store?: Pick<Storage, 'getItem'>): CountryId {
  try {
    const v = (store ?? globalThis.localStorage)?.getItem(TAB_KEY);
    if (v && COUNTRY_TABS.some((t) => t.id === v)) return v as CountryId;
  } catch {
    // storage blocked
  }
  return 'PL';
}

export function saveCountryTab(id: CountryId, store?: Pick<Storage, 'setItem'>): void {
  try {
    (store ?? globalThis.localStorage)?.setItem(TAB_KEY, id);
  } catch {
    // storage blocked or full: the tab is just not remembered
  }
}
