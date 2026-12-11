// The boat waves of an assault landing (Omaha): in every lane a landing craft loads offshore, sets off when it is
// full or after a short wait, runs in, drops its ramp and backs off; the next one is already loading behind it.
// The AI reinforcements of the landing side come in by these boats (ScenarioDef.landing.aiShare of them), players
// who pick a boat spawn ride in one. Runs on the host (online clients see the host's boats, src/game/netSync.ts).
import { LandingCraft } from '../entities/boat';
import { BOAT_CAP, lanesToLaunch, LOAD_WAIT_S, WAVE_MIN } from '../sim/boats';
import type { Faction } from '../sim/ballistics';
import type { Battle } from './battle';
import type { LandingLane } from './scenarios';

/** Men the player's boat carries at least when it sets off (gathered from the other boats waiting, the rest new men). */
export const PLAYER_WAVE = 18;
/** At most this many seconds of waiting offshore once the player is aboard. */
const PLAYER_WAIT_S = 8;

/** Where the boats of a lane land, one after another: spread along the beach so they do not pile up. */
const OFFSETS = [0, -0.6, 0.6, -0.3, 0.3, -0.9, 0.9, -0.15, 0.45];

interface Lane { def: LandingLane; since: number; loading: LandingCraft | null; n: number }

export class LandingDirector {
  private readonly lanes: Lane[];
  readonly faction: Faction;
  readonly cap: number;

  constructor(private readonly b: Battle, def: NonNullable<Battle['scenario']['landing']>) {
    this.faction = def.faction;
    this.cap = def.cap ?? BOAT_CAP;
    this.lanes = def.lanes.map((l) => ({ def: l, since: 99, loading: null, n: 0 }));
  }

  /** The first wave: a boat in every lane already well on its way in, waiting only a moment for its men. */
  start(): void {
    for (const l of this.lanes) this.launch(l, 0.45, 3, 1);
  }

  /** A boat for a lane. Later waves wait offshore for `minLoad` men (or LOAD_MAX_S) so no boat goes in near empty. */
  private launch(l: Lane, along = 0, wait = LOAD_WAIT_S, minLoad = WAVE_MIN): LandingCraft {
    const d = l.def;
    const off = OFFSETS[l.n++ % OFFSETS.length] * d.spread;
    const z = d.fromZ + (d.z - d.fromZ) * along;
    const boat = this.b.spawnBoat(this.faction, d.id, d.x + off + this.b.rng.range(-3, 3), z, d.x + off, d.z, wait);
    boat.minLoad = minLoad;
    l.loading = boat;
    return boat;
  }

  update(dt: number): void {
    for (const l of this.lanes) {
      l.since += dt;
      if (l.loading && (l.loading.run.phase !== 'loading' || !l.loading.alive)) {
        l.loading = null;
        l.since = 0;
      }
    }
    const afloat = this.b.boats.filter((bt) => bt.run.phase !== 'gone').length;
    const ids = lanesToLaunch(this.lanes.map((l) => ({ id: l.def.id, loading: !!l.loading, sinceLaunch: l.since })), afloat, this.cap);
    for (const id of ids) {
      const l = this.lanes.find((x) => x.def.id === id);
      if (l) this.launch(l);
    }
    for (const bt of [...this.b.boats]) if (bt.run.phase === 'gone') this.b.removeBoat(bt);
  }

  /** A place in a boat loading now (any lane), for an AI reinforcement; null if none is loading. */
  /** The men go to the player's boat first, then the first wave's emptiest, then the fullest of the later waves. */
  seatFor(): { boat: LandingCraft; seat: number } | null {
    let best: LandingCraft | null = null;
    let bestScore = -1;
    for (const l of this.lanes) {
      const bt = l.loading;
      if (!bt || bt.freeSeat() < 0) continue;
      // the first wave (minLoad 1) is spread over the lanes, later waves are gathered into one boat at a time
      const score = (hasPlayer(bt) ? 1000 : 0) + (bt.minLoad <= 1 ? 500 - bt.occupants : bt.occupants);
      if (score > bestScore) {
        best = bt;
        bestScore = score;
      }
    }
    return best ? { boat: best, seat: best.freeSeat() } : null;
  }

  /**
   * The player has boarded `boat`: the men waiting in the other boats offshore join it, it sets off within a few
   * seconds, and it is owed this many more new men to make up a wave of PLAYER_WAVE (the caller spawns them).
   */
  gatherFor(boat: LandingCraft): number {
    for (const l of this.lanes) {
      const other = l.loading;
      if (!other || other === boat || hasPlayer(other)) continue;
      for (const s of [...other.seats]) {
        if (!s || !s.alive || s.isPlayer || boat.occupants >= PLAYER_WAVE || boat.freeSeat() < 0) continue;
        other.unboard(s);
        boat.board(s);
      }
    }
    // a few seconds to look round, never long
    boat.run.wait = boat.run.t + Math.max(4, Math.min(PLAYER_WAIT_S, boat.run.wait - boat.run.t));
    return Math.max(0, PLAYER_WAVE - boat.occupants);
  }

  /** The boat loading in a lane now (a new one is launched for a player if the lane has none and the cap allows). */
  boatFor(lane: string): LandingCraft | null {
    const l = this.lanes.find((x) => x.def.id === lane);
    if (!l) return null;
    if (l.loading && l.loading.alive && l.loading.freeSeat() >= 0) return l.loading;
    const afloat = this.b.boats.filter((bt) => bt.run.phase !== 'gone').length;
    if (afloat < this.cap) return this.launch(l);
    // the cap is reached: a boat loading in another lane, if there is one
    return this.lanes.map((x) => x.loading).find((bt) => bt && bt.alive && bt.freeSeat() >= 0) ?? null;
  }
}

const hasPlayer = (bt: LandingCraft): boolean => bt.seats.some((s) => !!s && s.isPlayer && s.alive);

/** Any machine: the boat loading in a lane with a free place (on a client, one of the host's boats). */
export function loadingBoat(boats: readonly LandingCraft[], lane: string, fromBack: boolean): LandingCraft | null {
  let best: LandingCraft | null = null;
  for (const bt of boats) {
    if (bt.tag !== lane || !bt.alive || bt.run.phase !== 'loading' || bt.freeSeat(fromBack) < 0) continue;
    if (!best || bt.run.t > best.run.t) best = bt;
  }
  return best;
}
