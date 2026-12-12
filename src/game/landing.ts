// The boat waves of an assault landing (Omaha): in every lane a landing craft loads offshore, sets off when it is
// full or after a short wait, runs in, drops its ramp and backs off; the next one is already loading behind it.
// The AI reinforcements of the landing side come in by these boats (ScenarioDef.landing.aiShare of them), players
// who pick a boat spawn ride in one. Runs on the host (online clients see the host's boats, src/game/netSync.ts).
import { LandingCraft } from '../entities/boat';
import { BOAT_CAP, lanesToLaunch, LOAD_WAIT_S, WAVE_MIN } from '../sim/boats';
import type { Battle } from './battle';
import type { Fleet } from './fleet';
import type { FleetDef, LandingLane } from './scenarios';
import type { Faction } from '../sim/ballistics';

/** Men the player's boat carries at least when it sets off (gathered from the other boats waiting, the rest new men). */
export const PLAYER_WAVE = 18;
/** At most this many seconds of waiting offshore once the player is aboard. */
const PLAYER_WAIT_S = 8;

/** Where the boats of a lane land, one after another: spread along the beach so they do not pile up. */
/** A boat lowered from a transport runs at the compressed transit speed until it is this close to its landing point. */
const TRANSIT_BEYOND = 280;
/** Seconds a boat going back to its transport may take before it is gone (it is hoisted in when alongside). */
const RETURN_S = 240;

const OFFSETS = [0, -0.6, 0.6, -0.3, 0.3, -0.9, 0.9, -0.15, 0.45];

interface Lane { def: LandingLane; since: number; loading: LandingCraft | null; n: number }

export class LandingDirector {
  private readonly lanes: Lane[];
  readonly faction: Faction;
  readonly cap: number;

  /** With a fleet (ScenarioDef.landing.fleet): the AI comes only by boats lowered from the transports. */
  private readonly fleetDef: FleetDef | null;
  /** Boats lowered from a transport that still take on men (a few a frame, so a boatload costs no hitch). */
  private readonly filling: { boat: LandingCraft; left: number }[] = [];
  private launchT = 0;

  constructor(private readonly b: Battle, def: NonNullable<Battle['scenario']['landing']>, private readonly fleet: Fleet | null = null) {
    this.faction = def.faction;
    this.cap = def.cap ?? BOAT_CAP;
    this.lanes = def.lanes.map((l) => ({ def: l, since: 99, loading: null, n: 0 }));
    this.fleetDef = fleet ? def.fleet ?? null : null;
  }

  /** The AI of the landing side comes only by boat from the ships (no reinforcement on the beach). */
  get fromShips(): boolean {
    return !!this.fleetDef;
  }

  /**
   * Men still aboard the transports, ready to go down into the boats: the side's tickets less the men already
   * committed (alive ashore, in the boats, or about to board).
   */
  afloat(): number {
    const f = this.faction;
    let alive = 0;
    for (const s of this.b.soldiers) if (s.alive && s.faction === f) alive++;
    let pending = 0;
    for (const x of this.filling) pending += x.left;
    return Math.max(0, this.b.mission.tickets[f] - alive - pending);
  }

  /**
   * The first wave. With a fleet: a line of boats abreast across the whole front, full of men, already formed up and
   * running in (they land within the first minute), while the transports start lowering the next. Without: a boat in
   * every lane already well on its way in, waiting only a moment for its men.
   */
  start(): void {
    const fd = this.fleetDef;
    if (!fd) {
      for (const l of this.lanes) this.launch(l, 0.45, 3, 1);
      return;
    }
    const w = fd.firstWave, rng = this.b.rng;
    const laneZ = this.lanes[0]?.def.z ?? 0;
    for (let i = 0; i < w.boats; i++) {
      const tx = w.xFrom + ((w.xTo - w.xFrom) * (i + 0.5)) / w.boats + rng.range(-8, 8);
      const tz = laneZ + rng.range(-5, 5);
      const z = tz - w.startOut - rng.range(0, 30);
      const boat = this.b.spawnBoat(this.faction, this.laneFor(tx), tx + rng.range(-6, 6), z, tx, tz, 0);
      const home = this.fleet?.nearestTransport(tx);
      if (home) {
        boat.home.x = home.x;
        boat.home.z = home.z + 60;
      }
      boat.transitBeyond = TRANSIT_BEYOND;
      boat.run.leaveS = RETURN_S;
      boat.minLoad = w.men;
      for (let k = 0; k < w.men && boat.freeSeat() >= 0; k++) this.b.spawnAISoldier(this.faction, undefined, boat);
    }
  }

  /** The id of the lane nearest x (the boats are tagged with it). */
  private laneFor(x: number): string {
    let best = this.lanes[0]?.def.id ?? 'boat', bd = Infinity;
    for (const l of this.lanes) {
      const d = Math.abs(l.def.x - x);
      if (d < bd) {
        bd = d;
        best = l.def.id;
      }
    }
    return best;
  }

  /** A boat lowered from a transport's davit for `men` men, to land at a point along the front. */
  private lowerBoat(men: number): boolean {
    const fd = this.fleetDef!, rng = this.b.rng;
    const tx = rng.range(fd.landFrom, fd.landTo);
    const tz = (this.lanes[0]?.def.z ?? 0) + rng.range(-6, 6);
    const d = this.fleet?.takeDavit(tx);
    if (!d) return false;
    const wl = this.b.world.terrain.waterLevel;
    const boat = this.b.spawnBoat(this.faction, this.laneFor(tx), d.pos.x, d.pos.z, tx, tz, 0);
    boat.lower = Math.max(0, d.pos.y - (wl - 0.8));
    boat.transitBeyond = TRANSIT_BEYOND;
    boat.run.leaveS = RETURN_S;
    boat.minLoad = men;
    this.filling.push({ boat, left: men });
    return true;
  }

  /** The transports: men into the boats in the davits, and a new boat whenever the force ashore has room. */
  private updateFleet(dt: number): void {
    const fd = this.fleetDef!, b = this.b, f = this.faction;
    // the men climb down into the boats in the davits, a few a frame
    let budget = 4;
    for (let i = this.filling.length - 1; i >= 0; i--) {
      const x = this.filling[i];
      while (budget > 0 && x.left > 0 && x.boat.alive && x.boat.freeSeat() >= 0) {
        b.spawnAISoldier(f, undefined, x.boat);
        x.left--;
        budget--;
      }
      if (x.left <= 0 || !x.boat.alive || x.boat.freeSeat() < 0) {
        x.boat.minLoad = Math.max(1, Math.min(x.boat.minLoad, x.boat.occupants));
        this.filling.splice(i, 1);
      }
    }
    this.launchT -= dt;
    if (this.launchT > 0 || b.mission.result) return;
    this.launchT = fd.launchGap * b.rng.range(0.7, 1.3);
    let ashore = 0, afloat = 0;
    for (const s of b.soldiers) {
      if (!s.alive || s.faction !== f || s.isPlayer) continue;
      if (s.boat) afloat++;
      else ashore++;
    }
    for (const x of this.filling) afloat += x.left;
    const force = b.forceSize(f);
    const room = Math.floor(force * (1 + fd.afloatShare)) - ashore - afloat;
    const pool = this.afloat();
    const boats = b.boats.filter((bt) => bt.run.phase !== 'gone').length;
    const n = Math.min(fd.boatLoad, pool, room);
    // a boat goes down for a full load (or the last men in the ships)
    if (boats < this.cap && n > 0 && (n >= Math.min(8, fd.boatLoad) || n === pool)) this.lowerBoat(n);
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
    if (this.fleetDef) {
      this.updateFleet(dt);
      for (const l of this.lanes) if (l.loading && (l.loading.run.phase !== 'loading' || !l.loading.alive)) l.loading = null;
      for (const bt of [...this.b.boats]) if (bt.run.phase === 'gone') this.b.removeBoat(bt);
      return;
    }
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
