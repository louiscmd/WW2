// Scripted battle events: timed or conditional happenings that make a mission feel alive (naval
// barrages, a dive-bomber raid, reinforcements, radio reports) plus ambient activity (distant guns,
// smoke from burning buildings). The same director drives story-mode missions.
import { kit1939 } from '../sim/nations';
import { Vector3 } from 'three';
import { audio } from '../core/audio';
import { Rng } from '../core/math';
import { isThreat } from '../ai/soldierAI';
import { Faction, opponent } from '../sim/ballistics';
import { BZURA, MOKRA, mokraRoadX, WESTERPLATTE, WIZNA } from '../sim/terrain';
import type { Battle } from './battle';
import { bombStick, Contact, headingDir, jitterStart, pickTarget, planBarrage, rand, RandomSource, scheduleSorties, Sortie, SortiePlan, XZ } from './fireplan';
import { DIVE, LEVEL_LOW, LEVEL_MEDIUM, RaidPilotAI, RaidPlan } from '../ai/raidPilot';
import { findAircraft } from '../sim/flight';
import { jordanowEvents } from './battles/jordanow';
import { mlawaEvents } from './battles/mlawa';
import { omahaEvents } from './battles/omaha';
import { stalingradEvents } from './battles/stalingrad';
import { tarawaEvents } from './battles/tarawa';
import { alameinEvents } from './battles/alamein';
import { tomaszowEvents } from './battles/tomaszow';

export interface ScriptedEvent {
  id: string;
  /** Earliest mission time (s). */
  at?: number;
  /** Extra condition, checked once the time has come. */
  when?: (b: Battle) => boolean;
  run: (b: Battle) => void;
  /** Repeat interval in seconds (random 0.6x to 1.4x); omitted = once. */
  repeat?: number;
  /**
   * Start-time window in seconds (+/-) so no two games run alike. Omitted: repeating events get
   * about a third of their interval, one-offs keep their authored time.
   */
  jitter?: number;
}

interface Pending extends ScriptedEvent {
  next: number;
  fired: boolean;
}

const startOf = (rng: RandomSource, e: ScriptedEvent): number => {
  const at = e.at ?? 0;
  const w = e.jitter ?? (e.repeat ? Math.min(e.repeat * 0.35, Math.max(at, 5) * 0.6) : 0);
  return w > 0 ? jitterStart(rng, at, w) : at;
};

export class EventDirector {
  private readonly list: Pending[];
  private readonly rng: RandomSource;

  constructor(events: ScriptedEvent[], rng: RandomSource = new Rng((Math.random() * 0x7fffffff) | 0)) {
    this.rng = rng;
    this.list = events.map((e) => ({ ...e, next: startOf(rng, e), fired: false }));
  }

  add(e: ScriptedEvent, now: number): void {
    this.list.push({ ...e, next: Math.max(now, e.at === undefined ? now : startOf(this.rng, e)), fired: false });
  }

  update(b: Battle): void {
    if (b.mission.result) return;
    for (const e of this.list) {
      if (e.fired || b.time < e.next) continue;
      if (e.when && !e.when(b)) continue;
      e.run(b);
      if (e.repeat) e.next = b.time + e.repeat * (0.6 + this.rng.next() * 0.8);
      else e.fired = true;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------
/** Per-game randomness for scripted fire (the battle's own Rng, seeded from the clock). */
const rngOf = (b: Battle): RandomSource => b.rng;

/** Weight of a unit as an artillery target; recent firing gives a position away. */
function contactsOf(b: Battle, f: Faction): Contact[] {
  const out: Contact[] = [];
  const zone = b.mission.activeCapture?.zone?.def;
  const push = (x: number, z: number, w: number) => {
    if (zone && Math.hypot(x - zone.x, z - zone.z) < zone.radius + 60) w *= 2; // the contested ground
    out.push({ x, z, weight: w });
  };
  for (const s of b.soldiers) {
    if (!s.alive || s.inVehicle || s.faction !== f) continue;
    const w = s.weapons[s.weaponIndex];
    push(s.center.x, s.center.z, w && w.sinceShot < 8 ? 2.5 : 1);
  }
  for (const t of b.tanks) if (t.alive && t.faction === f) push(t.center.x, t.center.z, 4);
  // Parked, empty lorries and bicycles are not the fighting (shells and bombs went to the motor pool).
  for (const v of b.vehicles) if (v.alive && v.faction === f && isThreat(v)) push(v.center.x, v.center.z, 2);
  for (const g of b.aaGuns) if (g.alive && g.faction === f) push(g.center.x, g.center.z, 2);
  // machine-gun nests and flak guns that are manned (what the infantry called the dive bombers down on)
  for (const g of b.emplaced) if (!g.destroyed && g.gunner && g.faction === f) push(g.pos.x, g.pos.z, g.mech.sinceShot < 10 ? 4 : 2);
  return out;
}

/** Ground positions of a side's troops and vehicles (the ones its own fire must not hit). */
function positionsOf(b: Battle, f: Faction): XZ[] {
  const out: XZ[] = [];
  for (const s of b.soldiers) if (s.alive && !s.inVehicle && s.faction === f) out.push({ x: s.center.x, z: s.center.z });
  for (const t of b.tanks) if (t.alive && t.faction === f) out.push({ x: t.center.x, z: t.center.z });
  for (const v of b.vehicles) if (v.alive && v.faction === f && isThreat(v)) out.push({ x: v.center.x, z: v.center.z });
  for (const g of b.aaGuns) if (g.alive && g.faction === f) out.push({ x: g.center.x, z: g.center.z });
  for (const g of b.emplaced) if (!g.destroyed && g.gunner && g.faction === f) out.push({ x: g.pos.x, z: g.pos.z });
  return out;
}

/** When a script does not say who is firing: the side NOT holding the area is the one shelling it. */
function guessFiringSide(b: Battle, center: XZ, radius: number): Faction | null {
  let pl = 0, de = 0;
  const r = Math.max(radius * 2.5, 150);
  for (const p of positionsOf(b, Faction.Poland)) if (Math.hypot(p.x - center.x, p.z - center.z) < r) pl++;
  for (const p of positionsOf(b, Faction.Germany)) if (Math.hypot(p.x - center.x, p.z - center.z) < r) de++;
  if (pl === de) return null;
  return pl > de ? Faction.Germany : Faction.Poland;
}

/** Each side's guns sit on one bearing for the whole game (different every game). */
const batteryBearing = new WeakMap<Battle, Map<Faction, number>>();
function lineOfFire(b: Battle, firing: Faction | null, target: XZ, from: Vector3 | null): XZ {
  let dx: number, dz: number;
  if (from) {
    dx = target.x - from.x;
    dz = target.z - from.z;
  } else {
    let m = batteryBearing.get(b);
    if (!m) batteryBearing.set(b, (m = new Map()));
    const key = firing ?? Faction.None;
    let brg = m.get(key);
    if (brg === undefined) {
      // Guns behind the firing side's own lines when we can tell where those are.
      const own = firing !== null ? positionsOf(b, firing) : [];
      if (own.length) {
        let sx = 0, sz = 0;
        for (const p of own) { sx += p.x; sz += p.z; }
        brg = (Math.atan2(target.x - sx / own.length, -(target.z - sz / own.length)) * 180) / Math.PI;
      } else brg = rand(rngOf(b), 0, 360);
      m.set(key, brg);
    }
    const d = headingDir(brg + rand(rngOf(b), -12, 12));
    dx = d.x;
    dz = d.z;
  }
  const l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}

export interface FireOptions {
  /** The side firing; its troops are never targeted. Guessed from who holds the area when omitted. */
  firing?: Faction;
  /** The player gets no wide berth (Omaha: the beach is registered, nobody is spared): shells may land a few metres off. */
  dangerClose?: boolean;
}

/**
 * Shells landing over a few seconds. The aim point is drawn from where the enemy actually is
 * (clusters, vehicles, men who have just fired), favouring the authored area, and falls back to
 * that area when nobody is there. Ranging rounds bracket the target before fire for effect; shells
 * scatter in an ellipse along the line of fire, keeping clear of friendly troops and the player.
 */
export function barrage(b: Battle, center: { x: number; z: number }, radius: number, shells: number, kg: number, from: Vector3 | null, seconds = 20, opts: FireOptions = {}): void {
  const rng = rngOf(b);
  const firing = opts.firing ?? guessFiringSide(b, center, radius);
  const friendlies = firing !== null ? positionsOf(b, firing) : [];
  const pp = b.playerPosition();
  const pr = opts.dangerClose ? 6 : 60;
  const avoid = pp ? [{ x: pp.x, z: pp.z, r: pr }] : [];
  const enemies = firing !== null ? contactsOf(b, opponent(firing)) : [];
  const safe = Math.max(35, radius * 0.6);
  let target = pickTarget(rng, enemies, friendlies, {
    safeRadius: safe, clusterRadius: 40, avoid,
    prefer: { x: center.x, z: center.z, r: Math.max(radius * 3, 250), bonus: 4 },
  });
  if (!target) {
    const a = rand(rng, 0, Math.PI * 2), r = Math.sqrt(rng.next()) * radius * 0.6;
    target = { x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r };
  }
  const dir = lineOfFire(b, firing, target, from);
  const keepOut = [...friendlies.map((p) => ({ x: p.x, z: p.z, r: Math.min(safe, 30) })), ...(pp ? [{ x: pp.x, z: pp.z, r: opts.dangerClose ? 5 : 45 }] : [])];
  const plan = planBarrage(rng, { target, dir, shells, seconds, radius: radius * rand(rng, 0.8, 1.2), keepOut });
  const flight = from ? rand(rng, 1.3, 2.0) : 0;
  for (const s of plan) {
    b.later(s.t, () => {
      if (b.mission.result) return;
      // The player may have walked in since the plan was made.
      const now = b.playerPosition();
      if (now && Math.hypot(now.x - s.x, now.z - s.z) < (opts.dangerClose ? 4 : 40)) return;
      if (from) {
        b.effects.muzzleFlash(from, new Vector3(s.x - from.x, 0, s.z - from.z).normalize(), 12);
        // guns kilometres off (the warships off a beach) are the long rolling boom of heavy naval guns
        if (Math.hypot(s.x - from.x, s.z - from.z) > 1500) audio.navalGun(from, kg > 12);
        else audio.shot('tankGun', from);
      }
      const p = new Vector3(s.x, b.world.col.heightAt(s.x, s.z) + 0.5, s.z);
      b.later(flight, () => b.explode(p, s.ranging ? kg * 0.8 : kg * rand(rng, 0.85, 1.15), null, { walls: true }));
    });
  }
}

/** Compass word for a bearing (degrees). */
function compassWord(deg: number): string {
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** How an aircraft type attacks: the Ju 87 dives, the others bomb from a level run. */
export function raidPlanFor(id: string, alt?: number): RaidPlan {
  const a = findAircraft(id);
  if (a.role === 'diveBomber') return DIVE;
  const base = a.role === 'lightBomber' ? LEVEL_LOW : LEVEL_MEDIUM;
  return alt && alt > 300 ? { ...base, cruiseAgl: alt } : base;
}

/**
 * An air raid on the fighting near an authored point. The flight comes in from 4-5 km out (about a minute's
 * warning) on a bearing that varies each time, each aircraft with its own aiming point drawn from the enemy
 * actually there (clusters, vehicles, manned guns; never on its own side's men); the Ju 87s peel off one
 * after another into their dives, the light bombers make a level run. Their pilots react to the flak
 * (src/ai/raidPilot.ts). `alt` is the run height of level bombers (dive bombers approach at their own).
 */
export function raid(b: Battle, f: Faction, id: string, count: number, near: Vector3, alt: number, approachDeg = 0, spreadDeg = 60, opts: { warn?: boolean } = {}): void {
  const rng = rngOf(b);
  const pp = b.playerPosition();
  const target = pickTarget(rng, contactsOf(b, opponent(f)), positionsOf(b, f), {
    safeRadius: 90, clusterRadius: 50,
    prefer: { x: near.x, z: near.z, r: 220, bonus: 6 },
    // fair to the player: the bombs are not aimed at him in person (they may still fall near)
    avoid: pp && b.playerFaction !== f ? [{ x: pp.x, z: pp.z, r: 30 }] : [],
  }) ?? { x: near.x + rand(rng, -40, 40), z: near.z + rand(rng, -40, 40) };
  const plan = raidPlanFor(id, alt);
  const n = Math.max(1, count + Math.round(rand(rng, -1.4, 1.4)));
  const heading = (approachDeg + rand(rng, -spreadDeg, spreadDeg) + 360) % 360;
  const d = headingDir(heading);
  const right = { x: -d.z, z: d.x };
  const gy = b.world.heightAt(target.x, target.z);
  const dive = plan.mode === 'dive';
  // dive bombers each pick a point of the enemy position; level bombers lay their bombs along the run
  const aims = bombStick(rng, target, heading, n, dive ? rand(rng, 30, 60) : rand(rng, 25, 45));
  const far = rand(rng, 4000, 5000);
  const breakSide = rng.next() < 0.5 ? -1 : 1;
  for (let i = 0; i < n; i++) {
    // in line astern for the dive (each 15-20 s behind the one before), abreast for a level run
    const back = dive ? i * rand(rng, 450, 650) : Math.ceil(i / 2) * 60;
    const side = dive ? rand(rng, -40, 40) : (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 50;
    const pos = new Vector3(target.x - d.x * (far + back) + right.x * side, gy + plan.cruiseAgl * rand(rng, 0.92, 1.1), target.z - d.z * (far + back) + right.z * side);
    const a = b.spawnAircraft(f, id, true, 'bomber', pos, heading, 85);
    a.tag = 'raid';
    const aim = aims[i];
    const egress = heading + breakSide * rand(rng, 60, 110);
    // pilot error: a dive bomber's bombs fell within some 30 m of the aiming point, a level run's further
    const pilot = new RaidPilotAI(a, plan, new Vector3(aim.x, b.world.heightAt(aim.x, aim.z), aim.z), egress, dive ? 14 : 30, () => rng.next());
    if (i === 0) {
      pilot.onRelease = (_a, pressure) => {
        if (pressure > 0.8 && b.playerFaction === opponent(f)) b.say('Radio', 'The flak is putting them off. Bombs falling wide!');
      };
    }
    b.planeAI.set(a, pilot);
  }
  if (opts.warn !== false) {
    const from = compassWord(heading + 180);
    const what = dive ? 'dive bombers' : 'bombers';
    const own = b.playerFaction === f;
    const hasAA = b.emplaced.some((g) => g.spec.antiAircraft && g.faction === b.playerFaction && !g.destroyed);
    b.say('Radio', own
      ? `Our ${what} are coming in from the ${from}. Keep clear of the enemy positions.`
      : `Aircraft from the ${from}! ${n} ${what}!${hasAA ? ' Flak, stand to!' : ' Take cover!'}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Air support over the infantry battles: random raids each game
// ---------------------------------------------------------------------------------------------
interface AirSupport extends SortiePlan {
  /** Aircraft types with their weights. */
  types: [string, number][];
  count: [number, number];
}

const DE = Faction.Germany, PL = Faction.Poland;

/**
 * Who had aircraft over which battle (September-October 1939). The Luftwaffe flew close support over
 * almost every battle of the campaign: Ju 87 dive bombers above all, Do 17 Z on the troops and roads.
 * The Polish Bomber Brigade's PZL.23 Karaś attacked German columns in the first days and over the Bzura
 * (9-12 September), at heavy cost. By late September there was no Polish aviation left over Warsaw, and none
 * at all at Kock in October, where the Luftwaffe too appeared only now and then.
 */
export function airSupportFor(map: string): AirSupport[] {
  switch (map) {
    case 'westerplatte':
      // the dive-bomber raid of 2 September (the scripted 'stuka-raid' in the base events counts toward it)
      return [{ side: DE, chance: 1, min: 1, max: 2, firstAfter: 180, types: [['ju87b1', 1]], count: [3, 3] }];
    case 'countryside':
      // the railway town on 1 September: the Luftwaffe over the junction from dawn; a Karaś flight now and then
      return [
        { side: DE, chance: 1, min: 2, max: 3, firstAfter: 120, types: [['ju87b1', 3], ['do17z', 1]], count: [3, 3] },
        { side: PL, chance: 0.25, min: 1, max: 1, firstAfter: 240, types: [['pzl_23b', 1]], count: [2, 3] },
      ];
    case 'bzura':
      return [
        { side: DE, chance: 1, min: 2, max: 3, firstAfter: 150, types: [['ju87b1', 3], ['do17z', 1]], count: [3, 3] },
        { side: PL, chance: 0.7, min: 1, max: 1, firstAfter: 120, types: [['pzl_23b', 1]], count: [2, 3] },
      ];
    case 'warsaw':
      return [{ side: DE, chance: 1, min: 2, max: 3, firstAfter: 120, types: [['ju87b1', 3], ['do17z', 1]], count: [3, 3] }];
    case 'kock':
      return [{ side: DE, chance: 0.5, min: 1, max: 1, firstAfter: 240, types: [['ju87b1', 1]], count: [2, 3] }];
    case 'mokra':
      // Mokra, 1 September: Ju 87s were called down on the embankment and the villages in the afternoon
      // (the scripted 'stuka-raid' counts toward these)
      return [{ side: DE, chance: 1, min: 1, max: 2, firstAfter: 200, types: [['ju87b1', 1]], count: [3, 3] }];
    case 'wizna':
      // Wizna, 7-10 September: Ju 87s were sent against the bunkers (the scripted 'stuka-raid' counts toward these)
      return [{ side: DE, chance: 1, min: 1, max: 2, firstAfter: 240, types: [['ju87b1', 1]], count: [3, 3] }];
    case 'jordanow':
      // Jordanów, 1-2 September: Ju 87s over the Wysoka heights and the town (the scripted 'stuka-raid' counts)
      return [{ side: DE, chance: 1, min: 1, max: 2, firstAfter: 220, types: [['ju87b1', 1]], count: [3, 3] }];
    case 'mlawa':
      // Mława, 1-3 September: Ju 87s and Do 17s on the bunker line; the Bomber Brigade's Karaś struck Kempf's columns
      return [
        { side: DE, chance: 1, min: 1, max: 2, firstAfter: 220, types: [['ju87b1', 3], ['do17z', 1]], count: [3, 3] },
        { side: PL, chance: 0.4, min: 1, max: 1, firstAfter: 260, types: [['pzl_23b', 1]], count: [2, 3] },
      ];
    case 'tomaszow':
      // Tomaszów Lubelski, 17-20 September: Ju 87s over the town; no Polish aviation left by then
      return [{ side: DE, chance: 1, min: 1, max: 2, firstAfter: 200, types: [['ju87b1', 1]], count: [3, 3] }];
    default:
      return [];
  }
}

/** Scripted raids already in a battle's events (story beats): they count toward their side's raids. */
const isScriptedRaid = (e: ScriptedEvent): boolean => /raid/.test(e.id);

/**
 * The battle's events with the random air raids of this game added (infantry battles only). Each raid gives
 * its radio warning when the aircraft appear, about a minute before the bombs.
 */
export function withAirSupport(b: Battle, events: ScriptedEvent[]): ScriptedEvent[] {
  if (b.scenario.mode !== 'infantry') return events;
  // only teams flying their own 1939 aircraft (Poland, Germany) get air support until other nations have theirs
  const plans = airSupportFor(b.scenario.map).filter((p) => kit1939(p.side));
  if (!plans.length) return events;
  const rng = rngOf(b);
  const scripted: Sortie[] = events.filter(isScriptedRaid).map((e) => ({ side: DE, at: e.at ?? 0 }));
  const sorties = scheduleSorties(rng, plans, b.scenario.timeLimitS, scripted);
  const extra: ScriptedEvent[] = sorties.map((so, i) => {
    const plan = plans.find((p) => p.side === so.side)!;
    return {
      id: `air-${so.side === DE ? 'de' : 'pl'}-${i}`, at: so.at, jitter: 0,
      run: (bb) => airAttack(bb, plan),
    };
  });
  return [...events, ...extra];
}

/** One raid of a side's air support on the fighting now going on (the contested objective first). */
function airAttack(b: Battle, plan: AirSupport): void {
  const rng = rngOf(b);
  let w = rng.next() * plan.types.reduce((s, t) => s + t[1], 0);
  let id = plan.types[0][0];
  for (const [t, k] of plan.types) {
    w -= k;
    if (w <= 0) {
      id = t;
      break;
    }
  }
  const zone = b.mission.activeCapture?.zone?.def;
  // the attacker's aircraft hit the defence of the objective; the defender's the attackers forming up for it
  const enemy = opponent(plan.side);
  const baseOf = (f: Faction): XZ | undefined =>
    b.scenario.spawns.find((sp) => sp.faction === f && (sp.kind === 'base' || sp.kind === 'staging')) ?? b.scenario.spawns.find((sp) => sp.faction === f);
  let near: XZ | null = zone ? { x: zone.x, z: zone.z } : null;
  if (!near || b.scenario.attacker !== plan.side) {
    const own = baseOf(enemy);
    near = zone && own ? { x: (zone.x + own.x) / 2, z: (zone.z + own.z) / 2 } : own ?? near ?? { x: 0, z: 0 };
  }
  // they come from their own side of the battlefield
  const home = baseOf(plan.side);
  const approach = home ? (Math.atan2(near.x - home.x, -(near.z - home.z)) * 180) / Math.PI : rand(rng, 0, 360);
  const count = plan.count[0] + Math.floor(rng.next() * (plan.count[1] - plan.count[0] + 1));
  raid(b, plan.side, id, count, new Vector3(near.x, 0, near.z), raidPlanFor(id).cruiseAgl, approach, 50);
}

/** Distant gunfire: a rumble and a flash beyond the battlefield. */
export function distantGuns(b: Battle, bearingDeg: number, distance: number): void {
  const rng = rngOf(b);
  const pp = b.playerPosition() ?? new Vector3();
  const a = ((bearingDeg + rand(rng, -25, 25)) * Math.PI) / 180;
  const dist = distance * rand(rng, 0.8, 1.25);
  const p = new Vector3(pp.x + Math.sin(a) * dist, 0, pp.z - Math.cos(a) * dist);
  p.y = b.world.heightAt(p.x, p.z) + 2;
  const salvo = 1 + Math.floor(rng.next() * 6);
  let t = 0;
  for (let i = 0; i < salvo; i++) {
    const q = p.clone().add(new Vector3(rand(rng, -60, 60), 0, rand(rng, -60, 60)));
    b.later(t, () => {
      audio.explosion(q, rand(rng, 22, 36));
      b.effects.flakBurst(q.clone().setY(q.y + rand(rng, 2, 7)));
    });
    t += rand(rng, 0.2, 1.2);
  }
}

/** A building smoulders: a smoke column for the rest of the mission (spot and size vary a little). */
export function smoke(b: Battle, x: number, z: number, scale = 1.5, seconds = 3600): void {
  const rng = rngOf(b);
  const px = x + rand(rng, -5, 5), pz = z + rand(rng, -5, 5);
  const p = new Vector3(px, b.world.heightAt(px, pz) + 4, pz);
  b.effects.burn(() => p, seconds, 'smoke', scale * rand(rng, 0.8, 1.2));
}

const side = (b: Battle, pl: string, de: string): string => (b.playerFaction === Faction.Poland ? pl : de);

// ---------------------------------------------------------------------------------------------
// Per-map scripts
// ---------------------------------------------------------------------------------------------
export function eventsFor(b: Battle): ScriptedEvent[] {
  const map = b.scenario.map;
  if (map === 'westerplatte') {
    const W = WESTERPLATTE;
    const ship = new Vector3(W.battleship.x, 12, W.battleship.z);
    return [
      {
        id: 'opening-salvo', at: 4, jitter: 3,
        run: (bb) => {
          bb.say('Radio', side(bb, '04:45. The battleship in the canal has opened fire on the depot!', '04:45. Schleswig-Holstein opens fire. Assault groups, stand by.'));
          barrage(bb, { x: W.gate.x - 40, z: W.wallZ - 30 }, 60, 7, 18, ship, 25, { firing: Faction.Germany });
        },
      },
      {
        id: 'assault-1', at: 70, jitter: 15,
        run: (bb) => bb.say(side(bb, 'Guardhouse No. 1', 'Assault group'), side(bb, 'Germans massing south of the wall, at the railway gate!', 'Forward to the railway gate. Cut the wire.')),
      },
      {
        id: 'gate-falls', when: (bb) => bb.zoneOwner('gate') === Faction.Germany,
        run: (bb) => bb.say('Radio', side(bb, 'They are through the railway gate! Fall back on Guardhouse No. 1.', 'Railway gate taken. Next objective: Guardhouse No. 1.')),
      },
      {
        // The heavy dive-bomber raid on the depot took place on 2 September; this mission compresses time.
        id: 'stuka-raid', at: 260, jitter: 70,
        run: (bb) => {
          bb.say('Radio', side(bb, 'Aircraft overhead! Dive bombers! Take cover!', 'Stukas inbound on the barracks. Keep your heads down.'));
          raid(bb, Faction.Germany, 'ju87b1', 3, new Vector3(W.barracks.x, 0, W.barracks.z), 380, 0, 75, { warn: false });
          // Something catches fire once the bombs are down.
          bb.later(rand(bb.rng, 30, 70), () => smoke(bb, W.barracks.x - 8, W.barracks.z, 2.2));
        },
      },
      {
        id: 'naval-fire', at: 420, repeat: 240, jitter: 90,
        run: (bb) => {
          const z = bb.mission.activeCapture?.zone?.def;
          if (!z) return;
          bb.say('Radio', side(bb, `Heavy shells on ${z.name}!`, `Naval gunfire on ${z.name}. Assault after the barrage.`));
          barrage(bb, z, z.radius + 30, 5, 18, ship, 18, { firing: Faction.Germany });
        },
      },
      { id: 'distant-guns', at: 30, repeat: 35, run: (bb) => distantGuns(bb, rand(bb.rng, 200, 260), rand(bb.rng, 2500, 4000)) },
      { id: 'nowy-port-smoke', at: 1, run: (bb) => smoke(bb, -800, 120, 2.5) },
    ];
  }
  if (map === 'bzura') {
    const B = BZURA;
    return [
      {
        id: 'counterattack', at: 4,
        run: (bb) => bb.say('Radio', side(bb, 'The counter-offensive across the Bzura has begun. Take the bridge, then the village.', 'Polish forces are attacking across the Bzura. Hold the bridge and the village.')),
      },
      { id: 'village-smoke', at: 1, run: (bb) => { smoke(bb, B.village.x + 25, B.village.z + 30, 2); smoke(bb, B.manor.x - 20, B.manor.z + 15, 1.6); } },
      {
        id: 'bridge-barrage', at: 170, repeat: 260, jitter: 80,
        run: (bb) => {
          bb.say('Radio', side(bb, 'German artillery is shelling our attack!', 'Our artillery is firing on the Polish attack.'));
          barrage(bb, { x: B.bridge.x, z: B.bridge.z - 60 }, 70, 6, 12, null, 22, { firing: Faction.Germany });
        },
      },
      {
        id: 'convoy-report', at: 40, jitter: 15,
        run: (bb) => bb.say(side(bb, 'Reconnaissance', 'Radio'), side(bb, 'Enemy lorries on the east road, heading for the village.', 'Reinforcements are coming up the east road.')),
      },
      { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, rand(bb.rng, 0, 360), rand(bb.rng, 3000, 5000)) },
    ];
  }
  if (map === 'mokra') return mokraEvents();
  if (map === 'wizna') return wiznaEvents();
  if (map === 'jordanow') return jordanowEvents();
  if (map === 'mlawa') return mlawaEvents();
  if (map === 'tomaszow') return tomaszowEvents();
  if (map === 'omaha') return omahaEvents();
  if (map === 'stalingrad') return stalingradEvents();
  if (map === 'tarawa') return tarawaEvents();
  if (map === 'alamein') return alameinEvents();
  // Air theatre
  return [
    { id: 'distant-guns', at: 60, repeat: 60, run: (bb) => distantGuns(bb, rand(bb.rng, 250, 310), 8000) },
    {
      id: 'town-burning', when: (bb) => bb.bombRuns > 0,
      run: (bb) => {
        if (bb.bombTargetPos) smoke(bb, bb.bombTargetPos.x, bb.bombTargetPos.z, 4);
      },
    },
  ];
}

/**
 * Mokra, 1 September 1939. German batteries on the embankment and the farms; Ju 87s; the brigade's 75 mm
 * horse artillery on the attackers forming up; the armoured train Śmiały firing from the line east of the
 * crossing twice a battle (on the German tanks in front of the embankment); the border battle all round.
 */
function mokraEvents(): ScriptedEvent[] {
  const M = MOKRA;
  const crossing = { x: mokraRoadX(M.railZ(10)), z: M.railZ(10) };
  // the ground the attack must cross to reach the objective now contested (north of it)
  const approach = (bb: Battle): XZ => {
    const z = bb.mission.activeCapture?.zone?.def;
    return z ? { x: z.x, z: z.z - 110 } : { x: crossing.x, z: crossing.z - 150 };
  };
  const train = (id: string, at: number): ScriptedEvent => ({
    id, at, jitter: 90,
    run: (bb) => {
      bb.say('Radio', side(bb, 'The armoured train Śmiały is firing from the line to the east!', 'Armoured train on the railway to the east! Its guns are on our tanks.'));
      distantGuns(bb, 90, 900);
      const a = approach(bb);
      barrage(bb, { x: a.x - 20, z: a.z + 20 }, 80, 6, 10, null, 20, { firing: PL });
    },
  });
  return [
    {
      id: 'opening', at: 4, jitter: 3,
      run: (bb) => bb.say('Radio', side(bb,
        'Panzers coming down the road from the north! Brigade, hold Mokra and the embankment. Anti-tank guns, wait for close range.',
        'Panzer Division, attack. Through Mokra, over the railway, take the church. The Polish cavalry is dismounted and dug in.')),
    },
    {
      id: 'recon', at: 45, jitter: 15,
      run: (bb) => bb.say(side(bb, 'Patrol', 'Reconnaissance'), side(bb,
        'Tanks and infantry in front of Mokra III. Dozens of them.',
        'Anti-tank guns and riflemen behind the railway embankment. An armoured train reported on the line.')),
    },
    { id: 'mokra-smoke', at: 1, run: (bb) => { smoke(bb, M.mokra3.x + 30, M.mokra3.z - 20, 1.8); smoke(bb, M.mokra3.x - 40, M.mokra3.z + 25, 1.4); } },
    {
      id: 'de-art', at: 90, repeat: 170, jitter: 60,
      run: (bb) => {
        // the batteries fire on the objective now being attacked (the embankment until it falls)
        const z = bb.mission.activeCapture?.zone?.def;
        const name = !z || z.id === 'crossing' ? 'the embankment' : z.id === 'mokra3' ? 'Mokra III' : 'Mokra II';
        bb.say('Radio', side(bb, `German artillery on ${name}! Keep down!`, `Our artillery is firing on ${name}.`));
        const t = z ? { x: z.x + 30, z: z.z + 8 } : { x: crossing.x + 30, z: crossing.z + 8 };
        barrage(bb, t, 90, 6, 12, null, 22, { firing: DE });
      },
    },
    {
      id: 'pl-horse-art', at: 150, repeat: 200, jitter: 70,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Our horse artillery is firing on them. Seventy-fives!', 'Polish field guns shelling our approach!'));
        barrage(bb, approach(bb), 80, 5, 8, null, 18, { firing: PL });
      },
    },
    train('train-1', 330),
    train('train-2', 780),
    {
      id: 'stuka-raid', at: 420, jitter: 120,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Stukas over the railway! Take cover!', 'Stukas are on the way to the embankment.'));
        raid(bb, DE, 'ju87b1', 3, new Vector3(crossing.x + 40, 0, crossing.z + 20), 380, 0, 60, { warn: false });
      },
    },
    {
      id: 'mokra3-lost', when: (bb) => bb.zoneOwner('mokra3') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'Mokra III is lost. Back behind the embankment!', 'Mokra III taken. On to the level crossing.')),
    },
    {
      id: 'crossing-lost', when: (bb) => bb.zoneOwner('crossing') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'They are over the crossing! Hold the church and Mokra II.', 'Over the railway. Now the church of Mokra II.')),
    },
    { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, rand(bb.rng, 250, 340), rand(bb.rng, 3000, 5000)) },
  ];
}

/**
 * Wizna, 7-10 September 1939. Polish ckm and the garrison's few guns on the Narew crossing and the marsh early on;
 * German artillery and Ju 87s on the bunkers under attack; the engineers' pontoon; Raginis' last order on Góra Strękowa.
 */
function wiznaEvents(): ScriptedEvent[] {
  const W = WIZNA;
  const crossing = { x: (W.bridge.x + W.pontoon.x) / 2, z: W.riverZ((W.bridge.x + W.pontoon.x) / 2) };
  const zoneName = (id: string | undefined): string =>
    id === 'bridgehead' ? 'the river bank' : id === 'gora' ? 'Góra Strękowa' : 'the bunker line';
  // knocked-out tanks on the pontoon bridge or its ramps, and since when (the pioneers drag them clear)
  const wrecks = new Map<object, number>();
  const pz = W.riverZ(W.pontoon.x);
  return [
    {
      id: 'opening', at: 4, jitter: 3,
      run: (bb) => bb.say('Radio', side(bb,
        'Germans on the north bank of the Narew. The bridge is blown. Hold the bunkers, nobody falls back.',
        'XIX Corps, attack. Over the Narew, through the marsh, take the bunkers on the hills. The Poles are in concrete.')),
    },
    {
      id: 'recon', at: 40, jitter: 15,
      run: (bb) => bb.say(side(bb, 'Observation post', 'Reconnaissance'), side(bb,
        'Tanks and lorries on the road from the north, infantry coming across the meadows.',
        'Concrete bunkers on the ridge south of the river, machine guns in the embrasures.')),
    },
    {
      id: 'pl-river-fire', at: 30, repeat: 150, jitter: 40,
      when: (bb) => bb.zoneOwner('bridgehead') !== DE,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Our guns and ckm are firing on the crossing!', 'Polish guns are shelling the crossing and the marsh!'));
        const t = bb.rng.next() < 0.5 ? { x: crossing.x, z: crossing.z - 40 } : { x: rand(bb.rng, -120, 120), z: rand(bb.rng, -380, -220) };
        barrage(bb, t, 80, 5, 8, null, 18, { firing: PL });
      },
    },
    {
      id: 'pontoon', at: 45, jitter: 10,
      when: (bb) => bb.zoneOwner('bridgehead') !== DE,
      run: (bb) => bb.say('Radio', side(bb,
        'They are throwing a pontoon bridge over the river, east of the old bridge!',
        'Pioneers report: the pontoon bridge is across. Infantry and tanks, cross now.')),
    },
    {
      // the one bridge the tanks can use is not left blocked by a wreck for the rest of the battle
      id: 'pontoon-wrecks', at: 30, repeat: 15,
      run: (bb) => {
        for (const t of [...bb.tanks]) {
          if (t.alive || t.playerControlled || Math.abs(t.pos.x - W.pontoon.x) > 14 || Math.abs(t.pos.z - pz) > 62) continue;
          const since = wrecks.get(t) ?? bb.time;
          wrecks.set(t, since);
          if (bb.time - since < 40) continue;
          wrecks.delete(t);
          bb.removeTank(t);
          bb.say('Radio', side(bb, 'They have dragged a burnt-out tank off their bridge.', 'Pioneers have pushed the wreck off the pontoon bridge. The crossing is open.'));
        }
      },
    },
    {
      id: 'de-art', at: 80, repeat: 160, jitter: 60,
      run: (bb) => {
        // the batteries fire on the objective now being attacked
        const z = bb.mission.activeCapture?.zone?.def;
        const name = zoneName(z?.id);
        bb.say('Radio', side(bb, `German artillery on ${name}! Into the bunkers!`, `Our artillery is firing on ${name}.`));
        const t = z ? { x: z.x + 20, z: z.z + 15 } : { x: W.bunkers[2].x, z: W.bunkers[2].z };
        barrage(bb, t, 90, 6, 12, null, 22, { firing: DE });
      },
    },
    {
      id: 'stuka-raid', at: 400, jitter: 120,
      run: (bb) => {
        const z = bb.mission.activeCapture?.zone?.def;
        const t = z && z.id !== 'bridgehead' ? z : { x: W.bunkers[1].x, z: W.bunkers[1].z };
        const name = z && z.id !== 'bridgehead' ? zoneName(z.id) : 'the bunker line';
        bb.say('Radio', side(bb, `Stukas over ${name}! Take cover!`, `Stukas are on the way to ${name}.`));
        raid(bb, DE, 'ju87b1', 3, new Vector3(t.x, 0, t.z), 380, 0, 60, { warn: false });
      },
    },
    {
      id: 'bridgehead-lost', when: (bb) => bb.zoneOwner('bridgehead') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'They are over the Narew. Back to the bunkers!', 'Bridgehead on the south bank. On to the bunker line.')),
    },
    {
      id: 'bunker-line-lost', when: (bb) => bb.zoneOwner('bunker_line') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'The forward bunkers have fallen. Hold Góra Strękowa!', 'Forward bunkers taken. Now the command bunker on Góra Strękowa.')),
    },
    {
      id: 'raginis', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'gora',
      run: (bb) => bb.say(side(bb, 'Capt. Raginis', 'Radio'), side(bb,
        'Command bunker to all posts: we hold here. Nobody surrenders while I live.',
        'Captain Raginis is in the command bunker on Góra Strękowa. He will not give up.')),
    },
    { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, rand(bb.rng, 300, 400) % 360, rand(bb.rng, 3000, 5000)) },
  ];
}
