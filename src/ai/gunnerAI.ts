// Crews for emplaced weapons. An idle gun near friendly AI is taken over by the nearest man (machine
// gunners first) and, when another is near, an assistant who feeds the belts. The gunner sees and lays
// with the same rules as the infantry AI (isThreat, line of sight, visibility, aimAngles): he picks the
// most worthwhile target inside the gun's arc (men bunched together first), walks his bursts onto it,
// keeps firing short suppressive bursts into the area where the enemy was last seen, changes belts, the
// barrel or the water, and the crew leave the gun when the enemy gets round its flank or right up to it.
import { Vector3 } from 'three';
import { clamp, DEG, pointSegmentDistance, wrapRad } from '../core/math';
import { InfantryClass } from '../sim/infantry';
import { clampAim, EmplacedSpec, firstLayDeg, inArc, settledLayDeg, walkIn } from '../sim/emplaced';
import { solveIntercept } from '../sim/antiair';
import { EmplacedGun, gunOf } from '../entities/emplacedGun';
import type { Soldier } from '../entities/soldier';
import type { BattleContext, Combatant } from '../entities/types';
import type { World } from '../world/world';
import type { NavPoint } from '../world/nav';
import { aiRand } from './personality';
import { aimAngles, conspicuous, Exposure, exposurePoint, isThreat, sightPicture, spotTime, torsoPoint } from './soldierAI';

/** What target choice needs to know about the gun (a plain object in the tests). */
export interface GunView {
  spec: EmplacedGun['spec'];
  /** Emplacement facing, game yaw (radians). */
  facing: number;
}

export interface TargetOptions {
  /** World visibility (metres), as World.visibility(). */
  visibility: number;
  /** Line of sight test (eye to point). */
  los: (a: Vector3, b: Vector3) => boolean;
  /** The target held now (kept unless another is clearly better). */
  current?: Combatant | null;
  /**
   * Score factor (< 1 favours) for a man on his feet and on the move: the one running upright across open ground
   * is the target every gunner sees first. Default 0.75; lower on a beach ranged in for weeks (registeredFire).
   */
  movers?: number;
}

/** A man standing and moving faster than a walk (a player or AI running across the open). */
function onTheMove(c: Combatant): boolean {
  const s = c as unknown as { stance?: string; vel?: Vector3 };
  return s.stance === 'stand' && !!s.vel && Math.hypot(s.vel.x, s.vel.z) > 1.6;
}

/**
 * An anti-aircraft crew's error for one burst: in their estimate of the aircraft's velocity (m/s, a vector)
 * and in laying (radians of traverse and elevation). A new target is misjudged by about a fifth of its
 * speed; after some seconds of tracking, with the tracers to correct by, by a thirtieth (never less: the
 * course-and-speed estimate of a ring sight is coarse). Better crews err less. `n` draws a standard normal.
 */
export function aaCrewError(skill: number, trackT: number, speed: number, n: () => number): { vel: Vector3; yaw: number; pitch: number } {
  const sigma = speed * (0.035 + (0.26 - 0.16 * skill) * Math.exp(-trackT / 6));
  const lay = (0.15 + (1 - skill) * 0.3 + 0.4 * Math.exp(-trackT / 4)) * DEG;
  return { vel: new Vector3(n() * sigma, n() * sigma * 0.6, n() * sigma), yaw: n() * lay, pitch: n() * lay };
}

/** How far a mount engages targets on the ground (an anti-aircraft gun only if it was used so, and closer). */
export const groundReach = (spec: EmplacedSpec): number => (spec.antiAircraft ? spec.groundRange ?? 0 : spec.aiRange);

/** An aircraft still flying (not parked, landed or wrecked). */
function airborne(c: Combatant): boolean {
  const st = (c as { state?: { onGround?: boolean; crashed?: boolean } }).state;
  return !st || (!st.onGround && !st.crashed);
}

/** Velocity of a combatant (aircraft: its flight state; others: at rest as far as the gun crew can tell). */
export function velocityOf(c: Combatant, out = new Vector3()): Vector3 {
  const st = (c as { state?: { vel?: Vector3 } }).state;
  return st?.vel ? out.copy(st.vel) : out.set(0, 0, 0);
}

/** Yaw (game convention) from a point toward another. */
const yawTo = (from: Vector3, to: Vector3): number => Math.atan2(-(to.x - from.x), -(to.z - from.z));

/** The point the gunner aims at on a target (a man's chest, a vehicle's centre). */
export function aimPointOf(c: Combatant, out = new Vector3()): Vector3 {
  return torsoPoint(c, out);
}

/**
 * The target an emplaced gun's crew engages, or null. Perception as the infantry AI (enemies that are a
 * threat, within visibility, in line of sight), limited to what the gun can reach: inside its traverse
 * arc and range, not armour it cannot hurt (rifle-calibre guns hold fire on tanks), aircraft only from an
 * anti-aircraft mount. Nearer targets first; men with others close around them (a section bunched up, a
 * crew at work) are worth more to a machine gun, a lorry with men in it too.
 */
export function chooseTarget(gun: GunView, eye: Vector3, faction: number, candidates: Iterable<Combatant>, opts: TargetOptions): Combatant | null {
  const spec = gun.spec;
  // candidates in reach and in the arc, scored without the sight check (it does not change the score), then the
  // best that can actually be seen: the sight picture (rays) is only taken for the first few, not for every man of a
  // crowded beach
  const scored: { c: Combatant; score: number }[] = [];
  const men: Combatant[] = [];
  for (const c of candidates) {
    if (!c.alive || c.faction === faction || !isThreat(c)) continue;
    if (c.kind === 'aircraft' && (!spec.antiAircraft || !airborne(c))) continue;
    // rifle-calibre guns hold fire on tanks; so do the anti-aircraft guns' HE shells
    if (c.kind === 'tank' && (spec.munition.startsWith('792') || spec.antiAircraft)) continue;
    const d = c.center.distanceTo(eye);
    const reach = c.kind === 'aircraft' ? Math.max(500, spec.aiRange) : groundReach(spec);
    if (reach <= 0) continue;
    // an aircraft against the sky is seen much further than a man in the grass (in clear or overcast weather
    // all the way to the guns' reach; in mist or rain a few times the ground visibility)
    const seen = c.kind === 'aircraft' ? (opts.visibility >= 650 ? 4000 : opts.visibility * 4) : opts.visibility * (c.kind === 'soldier' ? 1 : 1.3);
    const range = Math.min(reach, seen);
    if (d > range) continue;
    if (!inArc(spec, wrapRad(yawTo(eye, c.center) - gun.facing))) continue;
    scored.push({ c, score: d });
    if (c.kind === 'soldier') men.push(c);
  }
  // men bunched together are the better target: neighbours within 8 m, counted on a coarse grid
  const grid = new Map<number, Combatant[]>();
  const key = (x: number, z: number): number => Math.floor(x / 8) * 4096 + Math.floor(z / 8);
  for (const m of men) {
    const k = key(m.center.x, m.center.z);
    const cell = grid.get(k);
    if (cell) cell.push(m);
    else grid.set(k, [m]);
  }
  for (const e of scored) {
    const c = e.c;
    if (c.kind === 'soldier') {
      let near = 0;
      const cx = Math.floor(c.center.x / 8), cz = Math.floor(c.center.z / 8);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const cell = grid.get((cx + i) * 4096 + cz + j);
        if (cell) for (const o of cell) if (o !== c && o.center.distanceTo(c.center) < 8) near++;
      }
      e.score *= Math.max(0.45, 1 - 0.15 * near);
      // (on a beach ranged in, the player running across the open draws the guns most of all: crossing it upright
      // is the deadly thing it was, not a matter of luck among two hundred men)
      const movers = opts.movers ?? 0.75;
      if (onTheMove(c)) e.score *= movers * ((c as unknown as { isPlayer?: boolean }).isPlayer && movers < 0.75 ? movers : 1);
    } else if (c.kind === 'vehicle') e.score *= 0.8;
    // an anti-aircraft crew's business is the aircraft: ground targets only when the sky is empty
    if (c.kind === 'aircraft') e.score *= spec.antiAircraft ? 0.15 : 4;
    if (c === opts.current) e.score *= 0.7;
  }
  scored.sort((a, b) => a.score - b.score);
  let tries = 0;
  for (const e of scored) {
    if (sightPicture(e.c, eye, opts.los)) return e.c;
    if (++tries >= 12) break;
  }
  return null;
}

/**
 * True when the enemy has got round the gun: a man close by outside its arc (it cannot be turned on him
 * from the emplacement), or anyone right up to it.
 */
export function flanked(gun: GunView, pivot: Vector3, faction: number, candidates: Iterable<Combatant>, los: (a: Vector3, b: Vector3) => boolean): boolean {
  for (const c of candidates) {
    if (!c.alive || c.faction === faction || c.kind !== 'soldier') continue;
    const d = Math.hypot(c.center.x - pivot.x, c.center.z - pivot.z);
    if (d > 30) continue;
    const off = wrapRad(yawTo(pivot, c.center) - gun.facing);
    const outside = !inArc(gun.spec, off, 15);
    if ((d < 7 || (outside && d < 30)) && los(pivot.clone().setY(pivot.y + 0.8), c.center)) return true;
  }
  return false;
}

interface KnownEnemies {
  knownEnemies(f: number): Map<Combatant, { pos: Vector3; age: number }>;
}

/** One gun's AI crew: laying, bursts, suppression, belts, barrel or water, leaving when flanked. */
export class GunnerAI {
  readonly gun: EmplacedGun;
  skill: number;
  target: Combatant | null = null;
  targetVisible = false;
  private think = aiRand() * 0.4;
  private reaction = 0;
  private burst = 0;
  private pause = 0;
  /** The gunner's laying error for this burst, degrees of traverse and elevation (walked in burst by burst). */
  private errYaw = 0;
  private errPitch = 0;
  /** What of the target shows over its cover: the chest, the shoulders or only the head (where he lays). */
  private exposure: Exposure = 'full';
  private readonly lastAim = new Vector3();
  /** Men the gunner has picked out, and when he last saw each (no new search for them for a while). */
  private readonly spotted = new Map<Combatant, number>();
  private suppress: Vector3 | null = null;
  private suppressUntil = 0;
  private lastSeen = new Vector3();
  private lastSeenTime = -99;
  private flankCheck = 1;
  /** Anti-aircraft fire: seconds tracking the same aircraft, the crew's error in its velocity and in laying. */
  private trackT = 0;
  private readonly velErr = new Vector3();
  private readonly layErr = { yaw: 0, pitch: 0 };
  private solveT = 0;
  private solution: { yaw: number; pitch: number; time: number; ok: boolean; range: number } | null = null;

  constructor(gun: EmplacedGun, skill = 0.6) {
    this.gun = gun;
    this.skill = skill;
    this.lastFired = gun.mech.fired;
  }

  /** Returns false when the crew leave the gun. */
  update(dt: number, ctx: BattleContext & Partial<KnownEnemies>): boolean {
    const g = this.gun;
    const s = g.gunner;
    if (!s || !s.alive || g.destroyed) return false;
    const f = s.faction;
    this.think -= dt;
    this.reaction -= dt;
    this.pause -= dt;
    this.flankCheck -= dt;
    const eye = g.sightEye();
    const los = (a: Vector3, b: Vector3): boolean => ctx.world.col.lineOfSight(a, b);
    if (this.flankCheck <= 0) {
      this.flankCheck = 0.8;
      if (flanked(g, g.pivot(), f, ctx.combatants(), los)) return false;
    }
    if (this.think <= 0) {
      this.think = 0.35 + aiRand() * 0.2;
      const ranged = g.layError < 1;
      const t = chooseTarget(g, eye, f, ctx.combatants(), { visibility: ctx.world.visibility(), los, current: this.target, movers: ranged ? 0.4 : 0.75 });
      const pic = t && t.kind !== 'aircraft' ? sightPicture(t, eye, los) : null;
      this.exposure = pic?.exposure ?? 'full';
      if (t && t !== this.target) {
        const d = t.center.distanceTo(eye);
        this.reaction = t.kind === 'aircraft' ? 1.2 + (1 - this.skill) * 1.5 + aiRand() * 0.8 : 0.4 + (1 - this.skill) * 0.7 + aiRand() * 0.3;
        const sameGroup = this.lastAim.distanceToSquared(t.center) < 25 && ctx.time - this.lastSeenTime < 3;
        // a man far off has to be made out first (a crew behind sandbags longer, one firing much sooner);
        // not one he has been watching, or the next man of the group he is firing at
        const known = ctx.time - (this.spotted.get(t) ?? -99) < 12;
        // (on a beach ranged in and watched for weeks a man on the open sand is picked out in a moment)
        if (t.kind === 'soldier' && !known && !sameGroup) this.reaction += spotTime(d, this.exposure, conspicuous(t), this.skill) * (0.6 + aiRand() * 0.9) * (ranged ? 0.5 : 1);
        this.trackT = 0;
        this.solution = null;
        if (t.kind === 'aircraft') this.newAirErrors(t);
        else if (sameGroup) {
          // the next man of the same group (the assistant beside the gunner just hit): the gun is laid
          // there already, the error mostly stays
          this.errYaw *= 1.1;
          this.errPitch *= 1.1;
        } else {
          // the first burst goes where he judged the target to be; he walks the next ones in from the strikes
          const e = firstLayDeg(this.skill, d);
          this.errYaw = gauss() * e;
          this.errPitch = gauss() * e;
        }
      }
      this.target = t;
      this.targetVisible = !!t;
      if (t) {
        this.lastSeen.copy(t.center);
        this.lastSeenTime = ctx.time;
        this.spotted.set(t, ctx.time);
        if (this.spotted.size > 64) for (const [c, at] of this.spotted) if (!c.alive || ctx.time - at > 12) this.spotted.delete(c);
      }
      // nothing in sight: fire into where the enemy was last seen (ours or the side's picture)
      // (an anti-aircraft gun keeps its shells for what its crew can see)
      if (!t && !g.spec.antiAircraft) this.pickSuppression(ctx, eye, f);
    }
    // belts, barrel, water
    const m = g.mech;
    if (m.ammo === 0 && !m.working) g.reload();
    else if (!m.working && m.needsService && (!this.targetVisible || m.heat.tempC > 520 || m.heat.worn)) g.service();
    else if (!m.working && !this.targetVisible && m.ammo < g.spec.beltRounds * 0.2 && m.belts > 0) g.reload();
    // the burst in progress: count what the gun fired since; a finished burst is followed by a pause
    this.burst -= this.firedSince;
    this.firedSince = 0;
    if (this.firing && this.burst <= 0) {
      this.firing = false;
      this.pause = this.targetVisible ? 0.5 + aiRand() * 0.8 : 1.6 + aiRand() * 2.2;
      // walks the next burst in from where the last one struck
      const r = this.lastAim.distanceTo(eye);
      this.errYaw = walkIn(this.errYaw, this.skill, r, gauss);
      // (a burst high over the target leaves no strikes to see, so the elevation is corrected less)
      this.errPitch = walkIn(this.errPitch, this.skill, r, gauss, this.errPitch > settledLayDeg(this.skill, r));
    }
    let fire = false;
    let aim: Vector3 | null = null;
    let body: Vector3 | null = null;
    let half = 0.9;
    if (this.target && this.targetVisible && this.target.alive && this.target.kind === 'aircraft' && g.spec.antiAircraft) {
      g.trigger = this.airFire(dt, this.target);
      this.firing = g.trigger;
      return true;
    }
    if (this.target && this.targetVisible && this.target.alive) {
      const t = this.target;
      body = exposurePoint(t, this.exposure);
      aim = body.clone();
      half = t.kind === 'soldier' ? 0.6 : 1.2;
      this.lastAim.copy(body);
    } else if (this.suppress && ctx.time < this.suppressUntil) {
      // a slow traverse to and fro across the area, at the height of a man lying or kneeling there
      const sw = Math.sin(ctx.time * 0.9 + g.id) * 3.5;
      const r = new Vector3(Math.cos(g.worldYaw), 0, -Math.sin(g.worldYaw));
      aim = this.suppress.clone().addScaledVector(r, sw);
      const gy = ctx.world.col.heightAt(aim.x, aim.z);
      aim.y = gy + 0.5;
      body = aim.clone();
    } else {
      this.suppress = null;
    }
    if (aim && body) {
      const a = aimAngles(eye, aim, body, half);
      // the laying error (on a seen target; suppressive fire sweeps an area anyway), larger when the gunner
      // himself is under fire
      const shaken = 1 + s.injury.suppression * 2;
      if (this.targetVisible) {
        a.yaw += clamp(this.errYaw * shaken * g.layError, -3, 3) * DEG;
        a.pitch += clamp(this.errPitch * shaken * g.layError, -2, 2) * DEG;
      }
      const want = clampAim(g.spec, wrapRad(a.yaw - g.facing), a.pitch);
      g.setAim(want.yaw, want.pitch);
      const dist = aim.distanceTo(eye);
      g.sightRange = clamp(Math.round(dist / 100) * 100, 100, g.spec.sightMaxRange);
      g.aimError = (1 - this.skill) * 0.25 * shaken;
      const aligned = Math.abs(wrapRad(want.yaw - g.aimYaw)) < 1.2 * DEG && Math.abs(want.pitch - g.aimPitch) < 1 * DEG;
      // (own men in the line of fire: looked for last, only when the gun is otherwise ready to fire)
      if (aligned && this.reaction <= 0 && this.pause <= 0 && !m.working && m.ammo > 0 && this.lineOfFireClear(ctx, eye, aim, dist, f)) {
        if (this.burst <= 0) {
          const close = dist < 150;
          this.burst = this.targetVisible ? (close ? 14 + Math.floor(aiRand() * 12) : 8 + Math.floor(aiRand() * 8)) : 5 + Math.floor(aiRand() * 6);
          // a light flak gun on the ground fires short bursts of shells, not belts of rifle rounds
          if (g.spec.antiAircraft) this.burst = 3 + Math.floor(aiRand() * 5);
        }
        fire = true;
      }
    }
    g.trigger = fire;
    this.firing = fire;
    return true;
  }

  private firing = false;
  private lastFired = 0;
  private firedSince = 0;

  /**
   * A new aircraft, or a burst seen to miss: the crew's estimate of its speed and course and their laying
   * are off by an amount that shrinks while they keep tracking the same aircraft (the tracers show them by
   * how much they miss). A fast aircraft is harder to judge; a better crew errs less.
   */
  private newAirErrors(t: Combatant): void {
    const e = aaCrewError(this.skill, this.trackT, velocityOf(t).length(), gauss);
    this.velErr.copy(e.vel);
    this.layErr.yaw = e.yaw;
    this.layErr.pitch = e.pitch;
  }

  /**
   * Laying on and firing at an aircraft: the fire-control solution for the crew's estimate of its velocity
   * (src/sim/antiair.ts), the layers' error on top; bursts while the gun is on, a pause after each to
   * correct by the tracers. Fires only inside the range at which the shell is still flying (before its
   * self-destroying element bursts it). Returns the trigger.
   */
  private airFire(dt: number, t: Combatant): boolean {
    const g = this.gun;
    const m = g.mech;
    this.trackT += dt;
    this.solveT -= dt;
    if (this.solveT <= 0 || !this.solution) {
      this.solveT = 0.12;
      const muzzle = g.muzzle();
      const est = velocityOf(t).add(this.velErr);
      const fuse = g.spec.selfDestructS ?? 10;
      const sol = solveIntercept(g.munition, g.spec.muzzleVelocity, muzzle, t.center, est, fuse);
      this.solution = {
        yaw: Math.atan2(-sol.dir.x, -sol.dir.z), pitch: Math.asin(clamp(sol.dir.y, -1, 1)), time: sol.time, ok: sol.ok,
        range: sol.point.distanceTo(muzzle),
      };
    }
    const sol = this.solution;
    const want = clampAim(g.spec, wrapRad(sol.yaw + this.layErr.yaw - g.facing), sol.pitch + this.layErr.pitch);
    g.setAim(want.yaw, want.pitch);
    g.sightRange = 0; // the lead is laid off by the crew; no range drum superelevation on top
    g.aimError = 0.03 + (1 - this.skill) * 0.05;
    // the burst in progress
    this.burst -= this.firedSince;
    this.firedSince = 0;
    if (this.firing && this.burst <= 0) {
      this.firing = false;
      this.pause = 0.35 + aiRand() * 0.6;
      this.newAirErrors(t); // corrected from the tracers, but never perfectly
    }
    const aligned = Math.abs(wrapRad(want.yaw - g.aimYaw)) < 2 * DEG && Math.abs(want.pitch - g.aimPitch) < 2 * DEG;
    const inReach = sol.ok && sol.range < g.spec.aiRange;
    if (!aligned || !inReach || this.reaction > 0 || this.pause > 0 || m.working || m.ammo <= 0) return false;
    if (this.burst <= 0) this.burst = g.spec.beltRounds <= 4 ? 4 + Math.floor(aiRand() * 5) : 6 + Math.floor(aiRand() * 7);
    return true;
  }

  /**
   * A new man at the gun (the assistant moving up after the gunner fell): he needs a few seconds to get
   * behind it, and lays afresh, a little less surely than the man before him had.
   */
  takeOver(): void {
    this.reaction = Math.max(this.reaction, 2 + aiRand() * 2);
    this.burst = 0;
    this.firing = false;
    this.errYaw *= 1.5;
    this.errPitch *= 1.5;
  }

  /** Called after the gun's update: rounds fired this frame. */
  afterGun(): void {
    this.firedSince += Math.max(0, this.gun.mech.fired - this.lastFired);
    this.lastFired = this.gun.mech.fired;
  }

  private pickSuppression(ctx: BattleContext & Partial<KnownEnemies>, eye: Vector3, f: number): void {
    const g = this.gun;
    if (g.mech.rounds < g.spec.beltRounds * 0.6) return; // keep the last belt for real targets
    let best: Vector3 | null = null;
    let bestScore = Infinity;
    const consider = (p: Vector3, age: number): void => {
      const d = p.distanceTo(eye);
      if (d < 20 || d > groundReach(g.spec) || age > 20) return;
      if (!inArc(g.spec, wrapRad(yawTo(eye, p) - g.facing))) return;
      const score = d + age * 15;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    };
    if (ctx.time - this.lastSeenTime < 15) consider(this.lastSeen, ctx.time - this.lastSeenTime);
    const known = ctx.knownEnemies?.(f);
    if (known) for (const [c, k] of known) if (c.kind !== 'aircraft' && c.kind !== 'tank') consider(k.pos, k.age);
    if (best) {
      this.suppress = (best as Vector3).clone();
      this.suppressUntil = ctx.time + 6 + aiRand() * 6;
    }
  }

  /** Never fire through friends in front of the gun. */
  private lineOfFireClear(ctx: BattleContext, eye: Vector3, target: Vector3, dist: number, f: number): boolean {
    const g = this.gun;
    for (const c of ctx.combatants()) {
      if (!c.alive || c.faction !== f || c.kind === 'aircraft' || c === g.gunner || c === g.loader) continue;
      const d = c.center.distanceTo(eye);
      if (d > dist + 5 || d < 0.6) continue;
      // own men, and own vehicles parked near the line (a motorcycle at the spawn is not shot up)
      const clear = c.kind === 'soldier' ? 1.3 : c.boundRadius + 0.5;
      if (pointSegmentDistance(c.center, eye, target) < clear) return false;
    }
    return true;
  }
}

// ---------------------------------------------------------------------------------------------
// Crew assignment: who goes to which gun, walking there, handing back to the infantry AI on leaving.
// ---------------------------------------------------------------------------------------------
interface CrewHost extends BattleContext {
  readonly emplaced: readonly EmplacedGun[];
  readonly soldiers: readonly Soldier[];
  readonly world: World;
  readonly netClient: boolean;
  knownEnemies(f: number): Map<Combatant, { pos: Vector3; age: number }>;
}

interface Walker {
  gun: EmplacedGun;
  role: 'gunner' | 'loader';
  path: NavPoint[];
  until: number;
  stuck: number;
  last: Vector3;
}

/** Enemy aircraft flying within 5 km of the gun. */
function aircraftNear(b: CrewHost, g: EmplacedGun): boolean {
  for (const c of b.combatants()) if (c.kind === 'aircraft' && c.alive && c.faction !== g.spec.side && airborne(c) && c.center.distanceTo(g.pos) < 5000) return true;
  return false;
}

/** Standard normal random number (the crews' errors). */
function gauss(): number {
  let u = 0;
  while (u === 0) u = aiRand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * aiRand());
}

/** How far men come to take an idle gun, or to feed one whose assistant fell, metres. */
const CREW_RANGE = 60;
/** A gun left empty this long (s) with nobody within CREW_RANGE: men come from up to CREW_RANGE_IDLE for it. */
const IDLE_WIDEN_S = 12;
const CREW_RANGE_IDLE = 150;

export class CrewDirector {
  readonly ai = new Map<EmplacedGun, GunnerAI>();
  private readonly walkers = new Map<Soldier, Walker>();
  private timer = 0.5;
  /** Battle time each gun was left without a gunner (cleared when it is manned again). */
  private readonly emptySince = new Map<EmplacedGun, number>();

  /** The soldier is serving a gun or on his way to one (the infantry AI leaves him alone). */
  busy(s: Soldier): boolean {
    return !!gunOf(s) || this.walkers.has(s);
  }

  /** The gun is wanted by an AI crew on its way. */
  claimed(g: EmplacedGun): boolean {
    for (const w of this.walkers.values()) if (w.gun === g && w.role === 'gunner') return true;
    return false;
  }

  /** Before the guns update: assignments, walking, crew AI. `eligible`: AI soldiers who may be sent. */
  update(dt: number, b: CrewHost, eligible: (s: Soldier) => boolean): void {
    this.timer -= dt;
    if (this.timer <= 0 && !b.netClient) {
      this.timer = 1.5;
      this.assign(b, eligible);
    }
    this.walk(dt, b);
    for (const [g, ai] of this.ai) {
      const s = g.gunner;
      if (s && !s.alive && !g.remote && !g.destroyed) {
        // the gunner is hit at the gun: the assistant pulls him aside and takes the gun over (a few
        // seconds); with nobody left at the gun it waits for men to come up (assign), it is not barred
        g.trigger = false;
        const l = g.loader;
        g.unman(s);
        if (l && l.alive && g.gunner === l && eligible(l)) ai.takeOver();
        else this.ai.delete(g);
        continue;
      }
      const ours = s && !g.remote && eligible(s);
      if (!ours || g.destroyed) {
        if (!s || g.destroyed || g.remote) this.ai.delete(g);
        else if (!eligible(s)) this.ai.delete(g); // the player took over
        continue;
      }
      if (!ai.update(dt, b)) {
        // flanked: the crew get out and fight as infantry; the gun is left for a while
        g.trigger = false;
        g.abandonedUntil = b.time + 25;
        this.emptySince.delete(g);
        g.unmanAll(b);
        this.ai.delete(g);
      }
    }
  }

  /** After the guns update. */
  afterGuns(): void {
    for (const ai of this.ai.values()) ai.afterGun();
  }

  private assign(b: CrewHost, eligible: (s: Soldier) => boolean): void {
    for (const g of b.emplaced) {
      if (g.destroyed || g.remote || b.time < g.abandonedUntil) continue;
      if (g.gunner) this.emptySince.delete(g);
      else if (!this.emptySince.has(g)) this.emptySince.set(g, b.time);
      // an AI man left at the gun without its crew AI (moved up while the gun updated): he serves it
      if (g.gunner && g.gunner.alive && eligible(g.gunner) && !this.ai.has(g)) this.ai.set(g, new GunnerAI(g, 0.45 + aiRand() * 0.4));
      const needGunner = !g.gunner && !this.claimed(g);
      const needLoader = !!g.gunner && !g.loader && eligible(g.gunner) && ![...this.walkers.values()].some((w) => w.gun === g && w.role === 'loader');
      if (!needGunner && !needLoader) continue;
      // nobody goes to a gun the enemy is already round
      if (needGunner && flanked(g, g.pivot(), g.spec.side, b.combatants(), (p, q) => b.world.col.lineOfSight(p, q))) continue;
      // an anti-aircraft gun wants its loader only when aircraft are about
      if (!needGunner && g.spec.antiAircraft && !aircraftNear(b, g)) continue;
      const seat = g.approachPoint();
      // at the start of the battle every gun's crew goes to it from further away (they are posted to it);
      // later only men close by take over an idle gun
      // (only a gun that has never had a crew: a gun whose crew fell is taken over by the men near it, not
      // by a man sent running across the battlefield)
      const early = b.time < 25 && g.mech.fired === 0 && !g.gunner;
      // a gun left standing empty a while, with nobody near enough, draws a man from further off rather
      // than staying silent for the rest of the battle
      const idle = needGunner && !early && b.time - (this.emptySince.get(g) ?? b.time) > IDLE_WIDEN_S;
      const range = g.spec.antiAircraft ? (early ? 400 : aircraftNear(b, g) ? 150 : 60) : early ? 260 : idle ? CREW_RANGE_IDLE : CREW_RANGE;
      let best: Soldier | null = null;
      let bestScore = Infinity;
      for (const s of b.soldiers) {
        if (!s.alive || s.inVehicle || s.isPlayer || s.remote || s.faction !== g.spec.side || this.busy(s) || !eligible(s)) continue;
        if (s.cls === InfantryClass.AntiTank && !g.spec.antiAircraft && !early) continue; // the anti-tank man keeps his rifle for the tanks
        const d = s.pos.distanceTo(seat);
        if (d > range) continue;
        let score = d;
        if (needGunner && s.cls === InfantryClass.MachineGunner) score *= 0.5;
        if (s.cls === InfantryClass.Medic || s.cls === InfantryClass.SquadLeader) score *= 1.8;
        if (s.injury.suppression > 0.6) score *= 1.5;
        if (score < bestScore) {
          bestScore = score;
          best = s;
        }
      }
      if (!best) continue;
      const role = needGunner ? 'gunner' : 'loader';
      const goal = role === 'gunner' ? g.approachPoint() : g.loaderWorld();
      const nav = b.world.nav;
      const path = nav?.findPath({ x: best.pos.x, z: best.pos.z }, { x: goal.x, z: goal.z }, 8000) ?? [{ x: goal.x, z: goal.z }];
      if (!path.length || Math.hypot(path[path.length - 1].x - goal.x, path[path.length - 1].z - goal.z) > 2.5) path.push({ x: goal.x, z: goal.z });
      this.walkers.set(best, { gun: g, role, path, until: b.time + 30 + best.pos.distanceTo(goal) / 3, stuck: 0, last: best.pos.clone() });
    }
  }

  private walk(dt: number, b: CrewHost): void {
    for (const [s, w] of this.walkers) {
      const g = w.gun;
      const taken = w.role === 'gunner' ? !!g.gunner : !g.gunner || !!g.loader;
      if (!s.alive || s.inVehicle || g.destroyed || g.remote || taken || b.time > w.until) {
        this.walkers.delete(s);
        continue;
      }
      const goal = w.role === 'gunner' ? g.seatWorld() : g.loaderWorld();
      // there, or held up by the bags or the gun in the last few metres (he crawls the rest)
      const left = Math.hypot(goal.x - s.pos.x, goal.z - s.pos.z);
      if (left < 1.4 || (left < 6 && w.stuck > 0.8)) {
        this.walkers.delete(s);
        if (g.man(s, w.role) && w.role === 'gunner') this.ai.set(g, new GunnerAI(g, 0.45 + aiRand() * 0.4));
        continue;
      }
      while (w.path.length > 1 && Math.hypot(w.path[0].x - s.pos.x, w.path[0].z - s.pos.z) < 0.9) w.path.shift();
      const wp = w.path[0] ?? goal;
      const yaw = Math.atan2(-(wp.x - s.pos.x), -(wp.z - s.pos.z));
      s.yaw += clamp(wrapRad(yaw - s.yaw), -6 * dt, 6 * dt);
      if (s.stance === 'prone') s.setStance('crouch', b);
      const far = Math.hypot(goal.x - s.pos.x, goal.z - s.pos.z) > 6;
      s.aiming = false;
      s.move({ forward: Math.abs(wrapRad(yaw - s.yaw)) < 0.8 ? 1 : 0.2, right: 0, sprint: far, jump: false }, dt, b);
      s.trigger(false, b);
      // stuck behind something: give up (another man may be closer next time)
      // (slower than a slow crouching walk; the old per-frame test took a crouching man, 1.9 m/s, for stuck)
      if (s.pos.distanceTo(w.last) < 0.4 * dt) w.stuck += dt;
      else w.stuck = 0;
      w.last.copy(s.pos);
      if (w.stuck > 3) this.walkers.delete(s);
    }
  }

  /** An AI soldier already at the gun as its gunner (the player's assistant taking over) gets the gunner AI. */
  adopt(g: EmplacedGun): void {
    if (g.gunner) this.ai.set(g, new GunnerAI(g, 0.6));
  }

  /** Forget a soldier (removed from the battle). */
  forget(s: Soldier): void {
    this.walkers.delete(s);
  }
}
