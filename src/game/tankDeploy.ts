// Tanks on call in infantry battles: the deploy screen offers every tank of the player's side, as often as he
// likes (the owner's choice: no tickets, no unlock). A short cooldown stops spawn-spamming one spot, and the
// player's own empty tanks and wrecks are capped so the map does not fill with them.
import { kit1939, nationOf, type SideNations, activeNations } from '../sim/nations';
import { tankEra, tankNation, TANKS, tanks1939 } from '../sim/armor';
import { Faction } from '../sim/ballistics';

/** Seconds between two tank deployments of one player. */
export const TANK_DEPLOY_COOLDOWN = 5;
/** Most of one player's requested tanks on the map at once (the one he is about to get included). */
export const PLAYER_TANK_CAP = 2;

/**
 * Tank ids the player of a side may deploy in (infantry battles): the 1939 tanks of Poland and Germany in a 1939
 * battle; in a battle of other nations the 1944 tanks of the side's own nation (the US Shermans at Omaha). Nations
 * without tanks of their own yet (Germany 1944) get none.
 */
export function deployTanks(f: Faction, n: SideNations = activeNations()): string[] {
  if (f === Faction.None) return [];
  const listed = battleTanks?.[f];
  if (listed) return listed.filter((id) => TANKS.some((t) => t.id === id));
  if (kit1939(f, n)) return tanks1939(f).map((t) => t.id);
  const nation = nationOf(f, n);
  return TANKS.filter((t) => t.side === f && tankEra(t) === 1944 && tankNation(t) === nation && !t.listedOnly).map((t) => t.id);
}

/** The current battle's own deploy list per side (ScenarioDef.deployTanks), if it has one. */
let battleTanks: Partial<Record<number, string[]>> | undefined;

/** Set by the battle when it starts (and cleared when it ends): its own list of tanks on call per side. */
export function setBattleTanks(list?: Partial<Record<number, string[]>>): void {
  battleTanks = list;
}

/** True when `id` is a tank of this side the player may deploy in. */
export function isDeployTank(f: Faction, id: string | undefined, n: SideNations = activeNations()): id is string {
  return !!id && deployTanks(f, n).includes(id);
}

/** Seconds left before the player may deploy in a tank again (0 = now). `lastAt` < 0: never. */
export function tankCooldownLeft(lastAt: number, now: number, cooldown = TANK_DEPLOY_COOLDOWN): number {
  return lastAt < 0 ? 0 : Math.max(0, lastAt + cooldown - now);
}

export interface RequestedTank {
  /** Somebody sits in it (the player, or another player who borrowed it). */
  manned: boolean;
}

/**
 * Which of a player's requested tanks (oldest first) to take off the map so that, with one more about to be
 * spawned, at most `cap` remain. Manned ones are never taken; the oldest unmanned (empty or wrecked) go first.
 */
export function tanksToClear<T extends RequestedTank>(oldestFirst: readonly T[], cap = PLAYER_TANK_CAP): T[] {
  const free = oldestFirst.filter((t) => !t.manned);
  const excess = oldestFirst.length + 1 - cap;
  return excess > 0 ? free.slice(0, excess) : [];
}
