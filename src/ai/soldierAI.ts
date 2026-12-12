// Infantry AI: perception with line of sight, target selection, path following, cover use under
// suppression, bounding advances for attackers, defensive positions for defenders, medics and bandaging.
import { Vector3 } from 'three';
import { clamp, DEG, pointSegmentDistance, wrapRad } from '../core/math';
import { InfantryClass } from '../sim/infantry';
import { cannotTake, isSidearm } from '../sim/items';
import type { CoverPoint } from '../world/builder';
import type { NavPoint } from '../world/nav';
import type { Soldier, SoldierInput } from '../entities/soldier';
import type { BattleContext, Combatant } from '../entities/types';
import type { GroundItem } from '../entities/groundItem';
import type { WeaponState } from '../entities/weapon';
import type { Squad } from './squad';
import { aiRand, aiRange, Personality, rollPersonality, sideTemper } from './personality';
import { gunOf } from '../entities/emplacedGun';

export interface AIOrder {
  /** Where to go (objective or rally point). */
  x: number;
  z: number;
  radius: number;
  mode: 'attack' | 'defend';
}

/**
 * What the battle offers a soldier short of ammunition: the fallen, the items lying about and the
 * same take functions the player uses (Battle provides them; other contexts, such as tests, may not).
 */
interface ResupplyHost {
  bodiesNear(p: Vector3, r: number): Soldier[];
  readonly groundItems: GroundItem[];
  takeFromBody(s: Soldier, body: Soldier, weapon: WeaponState | null): string | null;
  pickUp(s: Soldier, g: GroundItem): string | null;
  readonly netClient?: boolean;
}

function resupplyHost(ctx: BattleContext): ResupplyHost | null {
  const h = ctx as unknown as Partial<ResupplyHost>;
  if (typeof h.bodiesNear !== 'function' || typeof h.takeFromBody !== 'function' || typeof h.pickUp !== 'function' || !Array.isArray(h.groundItems)) return null;
  return h.netClient ? null : (h as ResupplyHost);
}

/** A trip to a body or to an item on the ground for ammunition (or for a loaded weapon). */
interface ResupplyTrip {
  body: Soldier | null;
  item: GroundItem | null;
  /** Take this weapon from the body (his own is empty); null = ammunition only. */
  weapon: WeaponState | null;
  x: number;
  z: number;
  until: number;
}

/** How far a soldier will go for ammunition (metres). */
const RESUPPLY_RANGE = 40;

/**
 * Worth shooting at: anything but a wheeled vehicle nobody sits in. An empty lorry, motorcycle or bicycle
 * parked at a spawn is no threat; shooting at one wastes the squad's fire (and, parked up a bank, sends
 * whole belts high over the heads of the men who are the real enemy).
 */
export function isThreat(c: Combatant): boolean {
  if (c.kind === 'horse') return false; // the rider is the threat (he is a combatant himself); a horse is no target
  if (c.kind !== 'vehicle') return true;
  const seats = (c as { seats?: readonly unknown[] }).seats;
  return !seats || seats.some((o) => o !== null && o !== false);
}

/** What the aiming code needs of a man's posture (a Soldier; plain objects in the tests may lack it). */
interface Posture {
  pos?: Vector3;
  stance?: 'stand' | 'crouch' | 'prone';
  eyeHeight?: number;
}

/**
 * The middle of a man's chest, where a shooter lays his sights: on the torso hit spheres of his stance
 * (src/entities/soldier.ts raycast), well below the head. A vehicle's or aircraft's centre otherwise.
 * (Aiming at centre + 0.4 m, as before, put the point of aim at the neck of a crouching man: about half of
 * every well-laid burst struck the head.)
 */
export function torsoPoint(c: Combatant, out = new Vector3()): Vector3 {
  if (c.kind !== 'soldier') return out.copy(c.center);
  const p = c as unknown as Posture;
  if (!p.pos || p.eyeHeight === undefined) return out.copy(c.center).setY(c.center.y + 0.1);
  return out.set(p.pos.x, p.pos.y + (p.stance === 'prone' ? 0.2 : p.eyeHeight - 0.5), p.pos.z);
}

/** A man's head (the top of what shows over a parapet). */
export function headPoint(c: Combatant, out = new Vector3()): Vector3 {
  if (c.kind !== 'soldier') return out.copy(c.center);
  const p = c as unknown as Posture;
  if (!p.pos || p.eyeHeight === undefined) return out.copy(c.center).setY(c.center.y + 0.6);
  return out.set(p.pos.x, p.pos.y + (p.stance === 'prone' ? 0.38 : p.eyeHeight + 0.05), p.pos.z);
}

/** How far below the centre of the head a shooter lays on a man of whom only the head shows (m). */
export const HEAD_AIM_DROP = 0.12;

/** How much of a man shows: all of his chest, his shoulders over cover, or only his head. */
export type Exposure = 'full' | 'shoulders' | 'head';

/** The point a shooter lays on for what shows of the target (see sightPicture). */
export function exposurePoint(c: Combatant, exposure: Exposure, out = new Vector3()): Vector3 {
  if (c.kind !== 'soldier' || exposure === 'full') return torsoPoint(c, out);
  if (exposure === 'head') {
    // laid on the chin, at the crest of the cover: what strikes low goes into the bags
    headPoint(c, out);
    return out.setY(out.y - HEAD_AIM_DROP);
  }
  // the shoulders: halfway between the chest and the chin
  const head = headPoint(c);
  torsoPoint(c, out);
  return out.setY((out.y + head.y - HEAD_AIM_DROP) / 2);
}

/**
 * What of a target can be seen from `eye`: its chest ('full'), its shoulders over cover ('shoulders'),
 * or only its head ('head': a crew behind a breastwork, a man behind a wall), with the point to aim at;
 * null when hidden. A shooter lays on the lowest part he can see, the crest of the cover, so the rounds
 * that strike low go into the cover and few into the head.
 */
export function sightPicture(c: Combatant, eye: Vector3, los: (a: Vector3, b: Vector3) => boolean): { point: Vector3; exposure: Exposure } | null {
  const chest = torsoPoint(c);
  if (los(eye, chest)) return { point: chest, exposure: 'full' };
  if (c.kind !== 'soldier') return null;
  const shoulders = exposurePoint(c, 'shoulders');
  if (los(eye, shoulders)) return { point: shoulders, exposure: 'shoulders' };
  if (!los(eye, headPoint(c))) return null;
  return { point: exposurePoint(c, 'head'), exposure: 'head' };
}

/**
 * The target gives himself away: he fired within the last two seconds (a rifle, or the gun he serves), or
 * he is on the move (a man running across a field is seen at once; one lying still behind bags is not).
 */
export function conspicuous(c: Combatant): boolean {
  if (c.kind !== 'soldier') return true; // engines, tracks and turrets are not missed
  const s = c as unknown as Soldier;
  const g = gunOf(s);
  if (g) return g.mech.sinceShot < 2;
  if (s.vel && Math.hypot(s.vel.x, s.vel.z) > 0.8) return true;
  return (s.weapon?.sinceShot ?? 99) < 2;
}

/**
 * Seconds to pick out a new target at `range` metres (on top of the reaction to it): next to nothing
 * close by, a few seconds for a man at 200-300 m, longer when only his head shows over cover; a gun or
 * rifle firing (flash, smoke, dust) or a man on the move gives himself away and is found much sooner.
 * `skill` 0..1.
 */
export function spotTime(range: number, exposure: Exposure, conspicuous: boolean, skill: number): number {
  const far = Math.max(0, range - 40) / 100;
  return far * (exposure === 'head' ? 3 : exposure === 'shoulders' ? 2.2 : 1.5) * (conspicuous ? 0.3 : 1) * (1.3 - 0.6 * skill);
}

/**
 * Yaw and pitch to fire from `eye` at `aimPoint`, a point on (or near) a body centred at `body` that
 * reaches `half` metres above and below its centre. The pitch is clamped so the line of sight never
 * passes further above or below the body than the body itself plus `slack` radians: whatever offset
 * the aim point carries, the shot goes at the target, never over it into the sky or into the ground.
 */
export function aimAngles(eye: Vector3, aimPoint: Vector3, body: Vector3, half: number, slack = 0.4 * DEG): { yaw: number; pitch: number } {
  const dx = aimPoint.x - eye.x, dz = aimPoint.z - eye.z;
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(aimPoint.y - eye.y, Math.max(0.3, Math.hypot(dx, dz)));
  const bh = Math.max(0.3, Math.hypot(body.x - eye.x, body.z - eye.z));
  const lo = Math.atan2(body.y - half - eye.y, bh) - slack;
  const hi = Math.atan2(body.y + half - eye.y, bh) + slack;
  return { yaw, pitch: clamp(pitch, lo, hi) };
}

/** Scratch list for perceive (one man thinks at a time). */
const _cands: { c: Combatant; score: number }[] = [];

/**
 * Whether an AI soldier should press the trigger now. A bolt, semi or single-shot weapon only fires on a fresh
 * press, so the finger stays off it while the bolt cycles or the gun is reloaded: the press after that is a new
 * one. An empty gun not yet reloading is pressed (that press starts the reload). Automatic weapons are held.
 */
export function readyToPress(w: WeaponState): boolean {
  return w.spec.mode === 'auto' || w.canFire() || (w.ammo <= 0 && !w.reloading);
}

export class SoldierAI {
  readonly s: Soldier;
  order: AIOrder | null = null;
  leader: Soldier | null = null;
  skill: number;
  private path: NavPoint[] = [];
  private pathGoal: NavPoint | null = null;
  private repath = 0;
  private think = aiRand() * 0.3;
  target: Combatant | null = null;
  /** The target is in sight right now (shared with the side's tactical picture). */
  targetVisible = false;
  private lastSeen = new Vector3();
  private reaction = 0;
  private cover: CoverPoint | null = null;
  private holdTimer = 0;
  private moveTimer = 0;
  private burst = 0;
  private shotWait = 0;
  private stuck = 0;
  private sidestep = 0;
  private sidestepDir = 1;
  private readonly lastPos = new Vector3();
  private aimOffset = new Vector3();
  /** How much of the target shows: the chest, or only the head over cover (what he aims at). */
  private exposure: Exposure = 'full';
  /** Enemies he has picked out and when he last saw each (found again at once for a while). */
  private readonly spotted = new Map<Combatant, number>();
  private healTarget: Soldier | null = null;
  private coverTime = 0;
  private grenadeTimer = 8 + aiRand() * 10;
  private lastSeenTime = -99;
  /** Running from a grenade: where to and until when. */
  private scatter: { x: number; z: number; until: number } | null = null;
  readonly state = { label: 'idle' };
  /** Squad membership and the squad's instructions. */
  squad: Squad | null = null;
  team = 0;
  /** Covering fire team: stay in cover instead of advancing. */
  holdPosition = false;
  /** Fire at this point (last known enemy position) when nobody is in sight. */
  suppressAt: Vector3 | null = null;
  /** Assault phase: grenades come out sooner. */
  grenadeEager = false;
  /** Follows the player (a player squad leader); the AI squad does not override it. */
  playerLed = false;
  /** Level of detail: 0 near the player, 1 middle distance, 2 far (thinks less often). */
  lod = 0;
  /** Time not yet simulated (a distant man's AI skipped a step: Battle.update). */
  lagDt = 0;
  /** A defender posted in a trench or pit (MapLayout.posts): he holds it, out of the squads. */
  post: { x: number; z: number } | null = null;
  private suppressWait = 0;
  // ---- stuck recovery (escalates while no progress is made) ----
  /** 0 = fine; 1 re-plan, 2 detour, 3 another position, 4 ask the squad, 5 hold where he stands. */
  stuckLevel = 0;
  /** Time without getting closer to the current waypoint. */
  private progressT = 0;
  private progressWp: NavPoint | null = null;
  private progressWd = Infinity;
  private progressGoal: NavPoint | null = null;
  /** Closest he had got to the goal when he got stuck; the escalation resets only once he beats it. */
  private escD = Infinity;
  private detour: { x: number; z: number; until: number } | null = null;
  private readonly avoidCover = new Map<CoverPoint, number>();
  private spotShift = 0;
  /** Gave up reaching his position: hold and fight from here until this time. */
  private holdUntil = 0;
  /** Number of times he has been stuck (for tests and the debug overlay). */
  stuckEvents = 0;
  private vaultWait = 0;
  // ---- ammunition from the fallen ----
  /** Going to a body or a dropped item for ammunition; cleared once taken (or given up). */
  resupply: ResupplyTrip | null = null;
  private nextResupplyCheck = 1 + aiRand() * 2;
  /** Bodies and items that could not be reached or held nothing after all: skipped for a while. */
  private readonly resupplySkip = new Map<object, number>();
  /** Number of times he has taken ammunition or a weapon on his own (for tests and the debug overlay). */
  resupplies = 0;
  /** Why the last trip ended without ammunition ('gone', 'late', 'blocked', 'under fire', 'refused'; for tests). */
  resupplyEnd = '';

  /** His own make-up: aim, reactions, nerve, dash (drawn per soldier, so every battle differs). */
  readonly personality: Personality;
  /** The side's temperament for this battle has been applied (on the first update). */
  private tempered = false;
  /** His own turn round the objective for his fallback spot (random, not his id). */
  private readonly spotPhase = aiRange(0, Math.PI * 2);

  constructor(s: Soldier, skill = 0.5) {
    this.s = s;
    this.skill = skill;
    this.personality = rollPersonality(skill);
  }

  /** A squad mate reports an enemy: look and be ready there even without seeing him yet. */
  hearContact(target: Combatant, pos: Vector3, time: number): void {
    if (this.targetVisible) return;
    if (this.target && this.target.alive && this.target !== target && time - this.lastSeenTime < 10) return;
    this.target = target;
    this.lastSeen.copy(pos);
    this.lastSeenTime = Math.max(this.lastSeenTime, time - 4);
  }

  private now = 0;

  /**
   * Called when he has made no progress towards where he wants to be. Each call goes one step further:
   * re-plan the route, step round the obstacle, pick another position, ask the squad for a new place,
   * and finally hold and fight where he stands instead of walking into a wall.
   */
  private escalateStuck(ctx: BattleContext, goal: NavPoint): void {
    const s = this.s;
    this.stuckEvents++;
    this.stuckLevel = Math.min(5, this.stuckLevel + 1);
    this.path = [];
    this.repath = 0;
    this.progressT = 0;
    this.progressWp = null;
    const nav = ctx.world.nav;
    switch (this.stuckLevel) {
      case 1:
        this.sidestep = 0.7;
        this.sidestepDir = aiRand() < 0.5 ? -1 : 1;
        break;
      case 2: {
        // step around: 5-8 m off to one side of the blocked direction, whichever side is open
        const wp = goal;
        const a = Math.atan2(wp.x - s.pos.x, wp.z - s.pos.z);
        const first = aiRand() < 0.5 ? 1 : -1;
        for (const side of [first, -first]) {
          for (const ang of [70, 110, 45]) {
            const r = 5 + aiRand() * 3;
            const b = a + side * ang * DEG;
            const p = { x: s.pos.x + Math.sin(b) * r, z: s.pos.z + Math.cos(b) * r };
            if (!nav || nav.isFree(p.x, p.z) && nav.walkable({ x: s.pos.x, z: s.pos.z }, p)) {
              this.detour = { ...p, until: ctx.time + 5 };
              return;
            }
          }
        }
        this.sidestep = 1;
        this.sidestepDir = -this.sidestepDir;
        break;
      }
      case 3:
        // that position cannot be reached from here: choose another
        if (this.cover) {
          this.avoidCover.set(this.cover, ctx.time + 45);
          this.releaseCover();
        }
        this.spotShift++;
        break;
      case 4:
        this.squad?.reportStuck(this);
        this.spotShift++;
        break;
      default:
        this.holdUntil = ctx.time + 15 + aiRand() * 10;
        this.state.label = 'hold (blocked)';
    }
  }

  private releaseCover(): void {
    if (this.cover && this.cover.claimedBy === this.s.id) this.cover.claimedBy = -1;
    this.cover = null;
  }

  private perceive(ctx: BattleContext): void {
    const s = this.s;
    const eye = s.eye();
    const fwd = s.forwardFlat();
    let best: Combatant | null = null;
    let bestExposure: Exposure = 'full';
    const recentlyHit = ctx.time - s.lastHitTime < 3;
    // in range and in view, scored by distance and kind; then the sight picture (rays) for the best few only: on a
    // crowded beach a man would otherwise test the sight to every one of two hundred enemies
    const vis = ctx.world.visibility();
    const cos75 = Math.cos(75 * DEG);
    const cands = _cands;
    cands.length = 0;
    for (const c of ctx.combatants()) {
      if (!c.alive || c.faction === s.faction || !isThreat(c)) continue;
      const dx = c.center.x - eye.x, dz = c.center.z - eye.z;
      const range = Math.min(c.kind === 'aircraft' ? 500 : c.kind === 'tank' ? 450 : 260, vis * (c.kind === 'soldier' ? 1 : 1.3));
      if (Math.abs(dx) > range || Math.abs(dz) > range) continue;
      const d = c.center.distanceTo(eye);
      if (d > range) continue;
      const fl = Math.hypot(dx, dz) || 1;
      const inFov = (dx * fwd.x + dz * fwd.z) / fl > cos75 || recentlyHit || d < 25;
      if (!inFov) continue;
      let score = d;
      if (c.kind === 'tank') score *= s.cls === InfantryClass.AntiTank ? 0.3 : 3;
      if (c.kind === 'aircraft') score *= 4;
      if (c === this.target) score *= 0.7;
      cands.push({ c, score });
    }
    cands.sort((a, b) => a.score - b.score);
    const tries = Math.min(cands.length, this.lod === 0 ? 8 : 5);
    for (let i = 0; i < tries; i++) {
      const pic = sightPicture(cands[i].c, eye, (a, b) => ctx.world.col.lineOfSight(a, b));
      if (!pic) continue;
      best = cands[i].c;
      bestExposure = pic.exposure;
      break;
    }
    cands.length = 0;
    this.exposure = bestExposure;
    if (best && best !== this.target) {
      // reaction, plus the time to make out a man far off (less if he gives himself away by firing)
      const d = best.center.distanceTo(eye);
      const known = ctx.time - (this.spotted.get(best) ?? -99) < 12 || (this.target !== null && best.center.distanceTo(this.lastSeen) < 6);
      const spot = best.kind === 'soldier' && !known ? spotTime(d, bestExposure, conspicuous(best), this.skill) * aiRange(0.6, 1.5) : 0;
      this.reaction = (0.35 + (1 - this.skill) * 0.6 + aiRand() * 0.3) * this.personality.reaction + spot;
      this.aimOffset.set((aiRand() - 0.5) * 0.6, (aiRand() - 0.5) * 0.5, (aiRand() - 0.5) * 0.6);
    }
    if (best) {
      this.target = best;
      this.targetVisible = true;
      this.lastSeen.copy(best.center);
      this.spotted.set(best, ctx.time);
      if (this.spotted.size > 32) for (const [c, at] of this.spotted) if (!c.alive || ctx.time - at > 12) this.spotted.delete(c);
    } else {
      this.targetVisible = false;
      if (this.target && (!this.target.alive || !isThreat(this.target) || this.lastSeen.distanceTo(s.pos) > 300)) this.target = null;
    }
  }

  /**
   * A cover point near `near` that faces the threat. Not always the single best one: any of the good
   * ones (within a few points of the best) may be chosen, so men do not take the same spots every game.
   */
  private findCover(ctx: BattleContext, threat: Vector3 | null, near: Vector3, maxDist: number, margin = 6): CoverPoint | null {
    const good: { c: CoverPoint; score: number }[] = [];
    let bestScore = Infinity;
    for (const c of ctx.world.cover) {
      // (the cheap box test first: a beach has a thousand cover points, obstacles and shell holes)
      if (Math.abs(c.x - near.x) > maxDist || Math.abs(c.z - near.z) > maxDist) continue;
      if (c.claimedBy !== -1 && c.claimedBy !== this.s.id) continue;
      const avoid = this.avoidCover.get(c);
      if (avoid !== undefined && avoid > this.now) continue;
      const d = Math.hypot(c.x - near.x, c.z - near.z);
      if (d > maxDist) continue;
      let score = d + Math.hypot(c.x - this.s.pos.x, c.z - this.s.pos.z) * 0.5;
      if (c.strong) score -= 25;
      if (threat) {
        const tx = threat.x - c.x, tz = threat.z - c.z;
        const tl = Math.hypot(tx, tz) || 1;
        const facing = (tx * c.nx + tz * c.nz) / tl;
        if (facing < 0.3) continue;
        score -= facing * 10;
      }
      bestScore = Math.min(bestScore, score);
      good.push({ c, score });
    }
    // any of the good ones, the better ones a little more often
    let total = 0;
    for (const g of good) if (g.score <= bestScore + margin) total += 1 / (1 + g.score - bestScore);
    let r = aiRand() * total;
    for (const g of good) {
      if (g.score > bestScore + margin) continue;
      r -= 1 / (1 + g.score - bestScore);
      if (r <= 0) return g.c;
    }
    return good.find((g) => g.score === bestScore)?.c ?? null;
  }

  private goTo(ctx: BattleContext, x: number, z: number): void {
    const nav = ctx.world.nav;
    if (this.pathGoal && Math.hypot(this.pathGoal.x - x, this.pathGoal.z - z) < 3 && this.repath > 0 && this.path.length) return;
    this.pathGoal = { x, z };
    this.repath = 6 + aiRand() * 3;
    if (!nav) {
      this.path = [{ x, z }];
      return;
    }
    this.path = nav.findPath({ x: this.s.pos.x, z: this.s.pos.z }, { x, z }, 25000) ?? [{ x, z }];
  }

  /** False if a friendly soldier stands near the line between the shooter and the target. */
  private lineOfFireClear(ctx: BattleContext, eye: Vector3, target: Vector3, dist: number): boolean {
    const x0 = Math.min(eye.x, target.x) - 1.2, x1 = Math.max(eye.x, target.x) + 1.2;
    const z0 = Math.min(eye.z, target.z) - 1.2, z1 = Math.max(eye.z, target.z) + 1.2;
    for (const c of ctx.combatants()) {
      if (c === this.s || !c.alive || c.faction !== this.s.faction || c.kind !== 'soldier') continue;
      if (c.center.x < x0 || c.center.x > x1 || c.center.z < z0 || c.center.z > z1) continue;
      const d = c.center.distanceTo(eye);
      if (d > dist || d < 0.5) continue;
      if (pointSegmentDistance(c.center, eye, target) < 1.1) return false;
    }
    return true;
  }

  /**
   * Suppressive fire at a point the squad last saw the enemy: bursts from machine guns, slow aimed
   * shots from rifles, never through friends and never into a wall right in front.
   */
  private suppressFire(dt: number, ctx: BattleContext, moving: boolean): boolean {
    const s = this.s;
    const p = this.suppressAt!;
    const w = s.weapon;
    const eye = s.eye();
    const dist = p.distanceTo(eye);
    if (moving || dist > 420 || dist < 15 || s.busy > 0 || w.ammo <= 0 && w.reserve <= 0 || w.spec.category === 'launcher') return false;
    const aim = p.clone().add(new Vector3(Math.sin(ctx.time * 1.7 + s.id) * 2.5, 0.4, Math.cos(ctx.time * 1.3 + s.id) * 2.5));
    // Suppressive fire goes at the ground where the enemy is, at body height: a stale point taken off a
    // vehicle roof or a man on a bridge deck never lifts the burst into the sky.
    const gy = ctx.world.col.heightAt(aim.x, aim.z);
    const ground = new Vector3(aim.x, Math.max(gy, Math.min(p.y, gy + 6)) + 0.6, aim.z);
    aim.y = clamp(aim.y, ground.y - 0.6, ground.y + 0.8);
    const to = aim.clone().sub(eye);
    const { yaw: wantYaw, pitch: wantPitch } = aimAngles(eye, aim, ground, 1.0);
    const turn = 3 * dt;
    s.yaw += clamp(wrapRad(wantYaw - s.yaw), -turn, turn);
    s.pitch += clamp(wantPitch - s.pitch, -turn, turn);
    const aligned = Math.abs(wrapRad(wantYaw - s.yaw)) < 4 * DEG;
    const blocked = ctx.world.col.raycast(eye, to.clone().normalize(), 14, { opaqueOnly: true });
    let fire = false;
    if (aligned && !blocked && this.suppressWait <= 0 && this.lineOfFireClear(ctx, eye, aim, dist)) {
      if (w.spec.mode === 'auto') {
        if (this.burst <= 0) this.burst = 5 + Math.floor(aiRand() * 6);
        fire = true;
      } else fire = readyToPress(w) && aiRand() < 0.5;
    }
    s.aiming = !moving && dist > 40;
    if (s.trigger(fire, ctx, 1.2)) {
      if (w.spec.mode === 'auto') {
        this.burst--;
        if (this.burst <= 0) this.suppressWait = 1.2 + aiRand() * 1.5;
      } else this.suppressWait = 2.5 + aiRand() * 3;
    }
    if (w.ammo === 0 && !w.reloading) s.reload();
    return true;
  }

  update(dt: number, ctx: BattleContext): void {
    const s = this.s;
    if (!s.alive) {
      this.releaseCover();
      this.resupply = null;
      return;
    }
    this.now = ctx.time;
    if (!this.tempered) {
      this.tempered = true;
      const t = sideTemper(ctx, s.faction);
      this.skill = clamp(this.skill + t.skillBias, 0.2, 0.92);
      this.personality.aggression *= t.aggression;
    }
    this.think -= dt;
    this.repath -= dt;
    this.reaction -= dt;
    this.shotWait -= dt;
    this.grenadeTimer -= dt * (this.grenadeEager ? 2 : 1) * this.personality.aggression;
    this.suppressWait -= dt;
    if (this.think <= 0) {
      this.think = [0.3, 0.6, 1.2][this.lod] + aiRand() * 0.15;
      this.perceive(ctx);
      this.decide(ctx);
    }
    this.act(dt, ctx);
  }

  private decide(ctx: BattleContext): void {
    const s = this.s;
    const supp = s.injury.suppression;
    if (this.targetVisible) this.lastSeenTime = ctx.time;
    // A live grenade close by: get away from it (any direction away, then drop flat behind cover).
    const g = ctx.grenadeNear?.(s.pos, 9);
    if (g && (!this.scatter || ctx.time > this.scatter.until)) {
      const dx = s.pos.x - g.x, dz = s.pos.z - g.z;
      const d = Math.hypot(dx, dz) || 1;
      this.scatter = { x: s.pos.x + (dx / d) * 10, z: s.pos.z + (dz / d) * 10, until: ctx.time + 2.5 };
    }
    // Grenade: at an enemy 10-32 m away, especially one hiding behind cover, when no friend is near him.
    if (this.target && this.target.kind === 'soldier' && this.target.alive && s.grenades > 0 && this.grenadeTimer <= 0 && s.busy <= 0 && ctx.time - this.lastSeenTime < 8) {
      const aim = this.targetVisible ? this.target.center : this.lastSeen;
      const d = Math.hypot(aim.x - s.pos.x, aim.z - s.pos.z);
      if (d > 10 && d < 32 && (!this.targetVisible || aiRand() < 0.35)) {
        let friendly = false;
        for (const c of ctx.combatants()) if (c.alive && c.faction === s.faction && c !== s && c.center.distanceTo(aim) < 9) friendly = true;
        if (!friendly) {
          const spot = aim.clone();
          spot.y = ctx.world.col.heightAt(spot.x, spot.z);
          if (s.throwGrenadeAt(ctx, spot)) this.grenadeTimer = 14 + aiRand() * 16;
        } else this.grenadeTimer = 3;
      }
    }
    // Treat bleeding when safe.
    const heavyBleed = s.injury.bleedPerSecond > 1 || s.injury.health < 50;
    if (s.injury.bleedPerSecond > 0 && (!this.targetVisible || heavyBleed) && s.bandages > 0 && s.busy <= 0) s.startBandage();
    // Medics look after wounded comrades nearby.
    if (s.cls === InfantryClass.Medic && s.medKits > 0 && !this.targetVisible) {
      if (!this.healTarget || !this.healTarget.alive || this.healTarget.injury.health > 80) {
        this.healTarget = null;
        for (const c of ctx.combatants()) {
          if (c.kind !== 'soldier' || c === s || c.faction !== s.faction || !c.alive) continue;
          const o = c as Soldier;
          if (o.injury.health < 60 && o.pos.distanceTo(s.pos) < 30 && !o.inVehicle) {
            this.healTarget = o;
            break;
          }
        }
      }
    }
    this.planResupply(ctx);
    const attacker = this.order?.mode === 'attack';
    if (attacker && !this.targetVisible && !this.holdPosition) this.releaseCover();
    if (this.target && this.targetVisible) {
      const threat = this.target.center;
      const dist = threat.distanceTo(s.pos);
      const wantCover = supp > this.personality.courage || s.injury.health < 45 || s.weapon.reloading;
      if (attacker && this.order && !this.holdPosition) {
        // Leap-frog: from cover to the next cover that is closer to the objective.
        const o = this.order;
        const myD = Math.hypot(o.x - s.pos.x, o.z - s.pos.z);
        // On an open beach under the guns (TerrainDef.openBeach) an obstacle is only a breather: lying there
        // is death too, so men leave it after a few seconds whatever the fire, and run on if no cover is ahead.
        const onBeach = ctx.world.terrain.openBeach?.(s.pos.x, s.pos.z) ?? false;
        const dwell = onBeach ? 2 + aiRand() * 2.5 : (6 + aiRand() * 4) / this.personality.aggression;
        if (!this.cover || (this.coverTime > dwell && (onBeach || supp < this.personality.courage - 0.1))) {
          const dx = (o.x - s.pos.x) / (myD || 1), dz = (o.z - s.pos.z) / (myD || 1);
          const reach = 18 + aiRand() * 8;
          const ahead = new Vector3(s.pos.x + dx * reach, 0, s.pos.z + dz * reach);
          let c = this.findCover(ctx, threat, ahead, 20, 0);
          if (c && Math.hypot(o.x - c.x, o.z - c.z) > myD - 5) c = null;
          if (c) {
            this.releaseCover();
            this.cover = c;
            c.claimedBy = s.id;
            this.coverTime = 0;
          } else if (!wantCover || onBeach) {
            this.releaseCover();
          }
        }
      } else if ((wantCover || !this.cover) && dist > 15) {
        const c = this.findCover(ctx, threat, s.pos, wantCover ? 25 : 12);
        if (c && c !== this.cover) {
          this.releaseCover();
          this.cover = c;
          c.claimedBy = s.id;
        }
      }
      this.state.label = this.cover ? 'engage (cover)' : 'engage';
    } else {
      this.state.label = ctx.time < this.holdUntil ? 'hold (blocked)' : this.order?.mode ?? 'idle';
    }
    if (this.resupply) this.state.label = this.resupply.weapon || this.resupply.item?.stack.kind === 'weapon' ? 'resupply (weapon)' : 'resupply';
  }

  // ------------------------------------------------------------------------------------------
  // Ammunition from the fallen
  // ------------------------------------------------------------------------------------------
  /** Rounds he has left for a weapon (loaded and spare). */
  private static rounds(w: WeaponState): number {
    return w.ammo + w.reserve;
  }

  /** His long arm (the weapon that matters): the first weapon that is not a pistol, else the first. */
  private mainWeapon(): WeaponState | undefined {
    return this.s.weapons.find((w) => !isSidearm(w.spec)) ?? this.s.weapons[0];
  }

  /** Point an enemy is (or was lately) shooting from, or null when no threat is known. */
  private threatPoint(ctx: BattleContext): Vector3 | null {
    if (this.target && this.target.alive && (this.targetVisible || ctx.time - this.lastSeenTime < 12)) {
      return this.targetVisible ? this.target.center : this.lastSeen;
    }
    return this.suppressAt;
  }

  /**
   * Seen from the enemy: is a man crouching at (x, z) exposed? A body behind a wall, a house or a
   * fold in the ground is not. Also checks the halfway point of the way there (open ground).
   */
  private exposedAt(ctx: BattleContext, threat: Vector3, x: number, z: number): { at: boolean; way: boolean } {
    const col = ctx.world.col;
    const eye = threat.clone().setY(Math.max(threat.y, col.heightAt(threat.x, threat.z) + 1.2));
    const at = new Vector3(x, col.heightAt(x, z) + 0.8, z);
    const mx = (x + this.s.pos.x) / 2, mz = (z + this.s.pos.z) / 2;
    const mid = new Vector3(mx, col.heightAt(mx, mz) + 1.0, mz);
    return { at: col.lineOfSight(eye, at), way: col.lineOfSight(eye, mid) };
  }

  /**
   * Low on ammunition (or out of it): picks the nearest body or dropped item within ~40 m that has
   * rounds for his weapons, or a loaded weapon when his own is empty. Under fire he only goes to one
   * the enemy cannot see (behind cover) and not across open ground; while he can still shoot back and
   * an enemy is in sight he keeps fighting unless the ammunition lies a few steps away in cover.
   */
  private planResupply(ctx: BattleContext): void {
    const s = this.s;
    if (this.resupply) {
      const r = this.resupply;
      const gone = r.body
        ? r.body.stripped || (r.weapon ? !r.body.weapons.includes(r.weapon) : s.ammoFrom(r.body, false).rounds <= 0)
        : !r.item || r.item.taken || r.item.stack.count <= 0;
      // caught in the open by heavy fire with rounds still in the rifle: back to fighting
      const hot = s.injury.suppression > 0.8 && SoldierAI.rounds(s.weapon) > 0;
      const why = gone ? 'gone' : ctx.time > r.until ? 'late' : this.stuckLevel >= 3 ? 'blocked' : hot ? 'under fire' : '';
      if (why) {
        this.resupplyEnd = why;
        this.endResupply(ctx, !gone);
      }
      return;
    }
    // the weapon in hand is dry: draw the other one if it has rounds (a pistol beats an empty rifle)
    if (SoldierAI.rounds(s.weapon) <= 0 && !s.weapon.reloading && s.busy <= 0) {
      const i = s.weapons.findIndex((w) => SoldierAI.rounds(w) > 0);
      if (i >= 0) s.switchWeapon(i);
    }
    if (ctx.time < this.nextResupplyCheck) return;
    this.nextResupplyCheck = ctx.time + 2 + aiRand() * 1.5;
    if (s.inVehicle || s.remote || s.busy > 0 || this.healTarget || (this.scatter && ctx.time < this.scatter.until)) return;
    const host = resupplyHost(ctx);
    const main = this.mainWeapon();
    if (!host || !main || main.spec.reserve <= 0) return;
    const empty = SoldierAI.rounds(main) <= 0;
    // low: under a third of the spare rounds he set out with
    const low = empty || main.reserve < main.spec.reserve * 0.34;
    if (!low) return;
    const supp = s.injury.suppression;
    const threat = this.threatPoint(ctx);
    const canFight = this.targetVisible && SoldierAI.rounds(s.weapon) > 0;
    // pinned down hard and still able to shoot: stay put
    if (supp > 0.7 && !empty) return;
    for (const [k, t] of this.resupplySkip) if (t < ctx.time) this.resupplySkip.delete(k);

    type Cand = { body: Soldier | null; item: GroundItem | null; weapon: WeaponState | null; x: number; z: number; d: number };
    const cands: Cand[] = [];
    for (const b of host.bodiesNear(s.pos, RESUPPLY_RANGE)) {
      if (b === s || this.resupplySkip.has(b)) continue;
      const d = Math.hypot(b.pos.x - s.pos.x, b.pos.z - s.pos.z);
      if (s.ammoFrom(b, false).rounds > 0) cands.push({ body: b, item: null, weapon: null, x: b.pos.x, z: b.pos.z, d });
      else if (empty) {
        // his rifle is dry and nothing on the body fits it: the fallen man's loaded weapon instead
        const w = b.lootWeapons().find((lw) => !isSidearm(lw.spec) && lw.spec.reserve > 0 && SoldierAI.rounds(lw) > 0 && !cannotTake(s, { kind: 'weapon', id: lw.spec.id, count: 1, full: 0 }));
        if (w) {
          const p = w === b.droppedWeapon ? b.droppedWeaponPos() : b.pos;
          cands.push({ body: b, item: null, weapon: w, x: p.x, z: p.z, d: d + 3 });
        }
      }
    }
    for (const g of host.groundItems) {
      if (g.taken || this.resupplySkip.has(g)) continue;
      if (Math.abs(g.pos.x - s.pos.x) > RESUPPLY_RANGE || Math.abs(g.pos.z - s.pos.z) > RESUPPLY_RANGE) continue;
      if (g.stack.kind !== 'ammo' && !(empty && g.stack.kind === 'weapon')) continue;
      if (cannotTake(s, g.stack)) continue;
      const d = Math.hypot(g.pos.x - s.pos.x, g.pos.z - s.pos.z);
      if (d > RESUPPLY_RANGE) continue;
      cands.push({ body: null, item: g, weapon: null, x: g.pos.x, z: g.pos.z, d: g.stack.kind === 'weapon' ? d + 5 : d });
    }
    if (!cands.length) return;
    cands.sort((a, b) => a.d - b.d);
    let best: Cand | null = null;
    let bestScore = Infinity;
    for (const c of cands.slice(0, 6)) {
      // with rounds still in the rifle and the enemy in sight: only a few steps away
      if (canFight && !empty && c.d > 8) continue;
      let score = c.d;
      if (threat) {
        const e = this.exposedAt(ctx, threat, c.x, c.z);
        // the enemy can see the body: only when out of ammunition, close by and not under fire
        if (e.at && !(empty && supp < 0.3 && c.d < 15)) continue;
        // across open ground in sight of the enemy: not while rounds are flying
        if (e.way && c.d > 6 && supp > 0.3) continue;
        score += (e.at ? 25 : 0) + (e.way ? 10 : 0);
      }
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) return;
    const nav = ctx.world.nav;
    if (nav && best.d > 2 && !nav.findPath({ x: s.pos.x, z: s.pos.z }, { x: best.x, z: best.z }, 6000)) {
      this.resupplySkip.set(best.body ?? best.item!, ctx.time + 30);
      return;
    }
    this.resupply = { body: best.body, item: best.item, weapon: best.weapon, x: best.x, z: best.z, until: ctx.time + 8 + best.d / 2 };
    this.path = [];
    this.repath = 0;
  }

  /** Ends the trip; one that failed (not reached in time, blocked) skips that body for a while. */
  private endResupply(ctx: BattleContext, failed: boolean): void {
    const r = this.resupply;
    if (!r) return;
    if (failed) this.resupplySkip.set(r.body ?? r.item!, ctx.time + 40);
    this.resupply = null;
    this.path = [];
    this.repath = 0;
    this.nextResupplyCheck = ctx.time + 1.5 + aiRand();
  }

  /** At the body or item: takes the ammunition (or the weapon) with the same functions the player uses. */
  private takeResupply(ctx: BattleContext): void {
    const s = this.s;
    const r = this.resupply!;
    const host = resupplyHost(ctx);
    if (!host) return this.endResupply(ctx, true);
    if (s.busy > 0) return;
    let ok = false;
    if (r.body) {
      ok = host.takeFromBody(s, r.body, r.weapon) === null;
      // a fresh weapon: the spare rounds on the body that fit it as well
      if (ok && r.weapon && s.ammoFrom(r.body, false).rounds > 0) {
        s.ammoFrom(r.body, true);
        s.busy = Math.max(s.busy, 1.2);
        s.busyLabel = 'Taking ammunition';
      }
    } else if (r.item) {
      // packets one at a time until the pouches are full or none are left
      for (let i = 0; i < 8 && !r.item.taken && !cannotTake(s, r.item.stack); i++) {
        if (host.pickUp(s, r.item) !== null) break;
        ok = true;
        if (r.item.stack.kind === 'weapon') break;
      }
      if (ok) {
        s.busy = Math.max(s.busy, 1.4);
        s.busyLabel = 'Taking ammunition';
      }
    }
    if (ok) {
      this.resupplies++;
      // back to the long arm if it has rounds again (else whatever has)
      const main = this.mainWeapon();
      const i = main && SoldierAI.rounds(main) > 0 ? s.weapons.indexOf(main) : s.weapons.findIndex((w) => SoldierAI.rounds(w) > 0);
      if (i >= 0 && i !== s.weaponIndex) s.switchWeapon(i);
    }
    if (!ok) this.resupplyEnd = 'refused';
    this.endResupply(ctx, !ok);
  }

  private act(dt: number, ctx: BattleContext): void {
    const s = this.s;
    const input: SoldierInput = { forward: 0, right: 0, sprint: false, jump: false };
    let moveTo: NavPoint | null = null;
    const engaging = this.target !== null && this.targetVisible;
    const order = this.order;
    // a defender's cover at an objective already lost is given up: he falls back to the line now held
    if (order?.mode === 'defend' && this.cover && !engaging && Math.hypot(this.cover.x - order.x, this.cover.z - order.z) > order.radius + 30) this.releaseCover();

    // ---- choose where to stand ----
    if (this.scatter && ctx.time < this.scatter.until) {
      moveTo = { x: this.scatter.x, z: this.scatter.z };
    } else if (this.resupply) {
      const r = this.resupply;
      if (Math.hypot(r.x - s.pos.x, r.z - s.pos.z) < 1.6) this.takeResupply(ctx);
      else moveTo = { x: r.x, z: r.z };
    } else if (this.healTarget && !engaging) {
      moveTo = { x: this.healTarget.pos.x, z: this.healTarget.pos.z };
      if (this.healTarget.pos.distanceTo(s.pos) < 2) {
        s.treat(this.healTarget);
        this.healTarget = null;
      }
    } else if (this.cover && (engaging || order?.mode === 'defend')) {
      moveTo = { x: this.cover.x, z: this.cover.z };
    } else if (engaging && order?.mode === 'attack' && !this.holdPosition) {
      // Bounding advance: move a few seconds, then stop and fire.
      this.moveTimer -= dt;
      if (this.moveTimer <= 0) {
        // holding -> move for 4-6 s; moving -> hold and fire for 2.5-4 s
        const dash = this.personality.aggression;
        this.moveTimer = this.holdTimer > 0 ? (3 + aiRand() * 3.5) * dash : (2 + aiRand() * 3) / dash;
        this.holdTimer = this.holdTimer > 0 ? 0 : 1;
      }
      const far = this.target ? this.target.center.distanceTo(s.pos) > 130 : true;
      if ((this.holdTimer === 0 || far) && order) moveTo = { x: order.x, z: order.z };
    } else if (this.leader && this.leader !== s && this.leader.alive && !engaging) {
      const lf = this.leader.forwardFlat();
      const slot = (s.id % 6) - 2.5;
      moveTo = { x: this.leader.pos.x - lf.x * 4 + lf.z * slot * 2.5, z: this.leader.pos.z - lf.z * 4 - lf.x * slot * 2.5 };
      // a slot beside the leader that falls in a wall or a minefield is moved to the nearest place a man can stand
      moveTo = ctx.world.nav?.nearestFree(moveTo.x, moveTo.z, 4) ?? moveTo;
    } else if (order && this.holdPosition && order.mode === 'attack') {
      // Covering team: stay put (in cover if there is any close by).
      if (!this.cover) {
        const c = this.findCover(ctx, this.suppressAt ?? this.lastSeen, s.pos, 12);
        if (c) {
          this.cover = c;
          c.claimedBy = s.id;
        }
      }
      if (this.cover) moveTo = { x: this.cover.x, z: this.cover.z };
    } else if (order) {
      if (order.mode === 'defend' && !this.cover) {
        const c = this.findCover(ctx, null, new Vector3(order.x, 0, order.z), order.radius + 25);
        if (c) {
          this.cover = c;
          c.claimedBy = s.id;
        }
      }
      if (this.cover) moveTo = { x: this.cover.x, z: this.cover.z };
      else {
        const k = this.spotPhase + this.spotShift * 1.7;
        moveTo = { x: order.x + Math.cos(k) * order.radius * 0.5, z: order.z + Math.sin(k) * order.radius * 0.5 };
        // a spot inside a house or a wall is moved to the nearest place a man can stand
        moveTo = ctx.world.nav?.nearestFree(moveTo.x, moveTo.z, 4) ?? moveTo;
      }
    }
    if (moveTo && ctx.time < this.holdUntil && !(this.scatter && ctx.time < this.scatter.until) && !this.resupply) {
      // gave up on reaching it for now: fight from here
      moveTo = null;
    } else if (this.holdUntil > 0 && ctx.time >= this.holdUntil) {
      this.holdUntil = 0;
      this.stuckLevel = 2; // try again, starting with a detour
    }
    const goal = moveTo;
    if (moveTo && this.detour) {
      if (ctx.time > this.detour.until || Math.hypot(this.detour.x - s.pos.x, this.detour.z - s.pos.z) < 1.2) {
        this.detour = null;
        this.path = [];
        this.repath = 0;
      } else moveTo = { x: this.detour.x, z: this.detour.z };
    }

    // ---- movement ----
    let moving = false;
    if (moveTo) {
      const d = Math.hypot(moveTo.x - s.pos.x, moveTo.z - s.pos.z);
      if (d > 1.2) {
        this.goTo(ctx, moveTo.x, moveTo.z);
        while (this.path.length > 1 && Math.hypot(this.path[0].x - s.pos.x, this.path[0].z - s.pos.z) < 1.5) this.path.shift();
        const wp = this.path[0] ?? moveTo;
        const dx = wp.x - s.pos.x, dz = wp.z - s.pos.z;
        const dl = Math.hypot(dx, dz) || 1;
        const moveYaw = Math.atan2(-dx, -dz);
        let rel = wrapRad(moveYaw - s.yaw);
        // across an open beach under fire (TerrainDef.openBeach) an attacker runs for the shore, firing or not
        const beachRun = this.order?.mode === 'attack' && !this.holdPosition && d > 6 &&
          (ctx.world.terrain.openBeach?.(s.pos.x, s.pos.z) ?? false);
        if (!engaging || beachRun) {
          s.yaw += clamp(wrapRad(moveYaw - s.yaw), -4 * dt, 4 * dt);
          rel = wrapRad(moveYaw - s.yaw);
        }
        input.forward = Math.cos(rel);
        input.right = -Math.sin(rel);
        if (this.sidestep > 0) {
          this.sidestep -= dt;
          input.right += this.sidestepDir;
        }
        input.sprint = (!engaging && d > 25 && s.injury.suppression < 0.4) || (!!this.scatter && ctx.time < this.scatter.until) || beachRun;
        moving = dl > 0.1;
      } else if (this.cover && moveTo.x === this.cover.x) {
        s.setStance('crouch');
        this.coverTime += dt;
      }
    }
    // Stance: crouch when engaging or suppressed; stand to run. Machine gunners lie down behind the bipod
    // when they fire from a position; a rifleman pinned down in the open (no cover claimed) goes flat.
    const mgPosition = engaging && !moving && (s.cls === InfantryClass.MachineGunner);
    const pinnedInOpen = s.injury.suppression > this.personality.courage + 0.25 && !this.cover && !moving;
    if (mgPosition || pinnedInOpen) {
      if (s.stance !== 'prone') s.setStance('prone', ctx);
    } else if (engaging || s.injury.suppression > 0.5) {
      if (!input.sprint) s.setStance('crouch', ctx);
    } else if (moving) s.setStance('stand', ctx);
    if (input.sprint || (moving && s.stance === 'prone' && s.injury.suppression < 0.6)) s.setStance('stand', ctx);

    // Stuck detection: not moving at all for 1.2 s, or 6 s without getting closer to the current
    // waypoint (sliding along a wall, circling a corner). Progress is measured per waypoint, so a
    // route that first leads away from the goal (out of a door at the back) is not "stuck".
    if (moving && goal && moveTo) {
      const moved = s.pos.distanceTo(this.lastPos);
      if (moved < 0.3 * dt) this.stuck += dt;
      else this.stuck = Math.max(0, this.stuck - dt);
      // Pressed against something low (sandbags, a garden wall): climb over it.
      this.vaultWait -= dt;
      if (this.stuck > 0.35 && this.vaultWait <= 0) {
        this.vaultWait = 1;
        const wpv = this.path[0] ?? moveTo;
        if (s.tryVault(new Vector3(wpv.x - s.pos.x, 0, wpv.z - s.pos.z), ctx)) this.stuck = 0;
      }
      const gd = Math.hypot(goal.x - s.pos.x, goal.z - s.pos.z);
      if (!this.progressGoal || Math.hypot(goal.x - this.progressGoal.x, goal.z - this.progressGoal.z) > 4) {
        // a new goal: start afresh
        this.progressGoal = { x: goal.x, z: goal.z };
        this.stuckLevel = 0;
        this.escD = Infinity;
      }
      const wp = this.path[0] ?? moveTo;
      const wd = Math.hypot(wp.x - s.pos.x, wp.z - s.pos.z);
      if (!this.progressWp || Math.hypot(wp.x - this.progressWp.x, wp.z - this.progressWp.z) > 1) {
        this.progressWp = { x: wp.x, z: wp.z };
        this.progressWd = wd;
        this.progressT = 0;
      } else if (wd < this.progressWd - 1) {
        this.progressWd = wd;
        this.progressT = 0;
      }
      this.progressT += dt;
      if (gd < this.escD - 3) {
        // clearly past the place where he got stuck
        this.stuckLevel = 0;
        this.escD = Infinity;
      }
      if (this.stuck > 1.2 || this.progressT > 6) {
        this.stuck = 0;
        this.escD = Math.min(this.escD, gd);
        this.escalateStuck(ctx, wp);
      }
    } else if (!moving) this.stuck = 0;
    this.lastPos.copy(s.pos);
    s.move(input, dt, ctx);

    // ---- aiming and firing ----
    let fire = false;
    if (engaging && this.target) {
      const eye = s.eye();
      // Aim at the body: a soldier's chest (or his head where only that shows over cover) or a vehicle's
      // centre, plus his own small offset; the pitch never leaves the target's outline (aimAngles).
      const soldier = this.target.kind === 'soldier';
      const body = exposurePoint(this.target, this.exposure);
      const aim = body.clone().add(this.aimOffset);
      const dist = aim.distanceTo(eye);
      const half = soldier ? 0.5 : Math.max(0.6, this.target.boundRadius * 0.5);
      const { yaw: wantYaw, pitch: wantPitch } = aimAngles(eye, aim, body, half);
      const turn = Math.max(1.5, 2.5 + this.skill * 3 + this.personality.handling) * dt;
      s.yaw += clamp(wrapRad(wantYaw - s.yaw), -turn, turn);
      s.pitch += clamp(wantPitch - s.pitch, -turn, turn);
      const err = Math.abs(wrapRad(wantYaw - s.yaw)) + Math.abs(wantPitch - s.pitch);
      const w = s.weapon;
      const canHurt = this.target.kind === 'soldier' || this.target.kind === 'vehicle' || w.munition.penetrationMm > 12;
      const clear = this.lineOfFireClear(ctx, eye, this.target.center, dist);
      // Launchers: the sight set for his estimate of the range; rockets kept for vehicles and for men within the
      // weapon's reach but not on top of him (the bazooka against a machine-gun nest, never at 5 m).
      const launcher = w.spec.category === 'launcher';
      const reach = launcher ? (w.spec.disposable ? 45 : 160) : Infinity;
      // the sight is only set for a target he may fire at (a range far beyond the weapon's reach has no sight mark)
      if (launcher && dist <= reach) w.setSightRange(dist * (0.9 + aiRand() * 0.2));
      const launcherOk = !launcher || (dist <= reach && (this.target.kind !== 'soldier' || (dist > 15 && dist < reach * 0.7)));
      if (this.reaction <= 0 && err < 3 * DEG && canHurt && clear && launcherOk && this.shotWait <= 0 && s.busy <= 0 && readyToPress(w)) {
        if (w.spec.mode === 'auto') {
          if (this.burst <= 0) {
            this.burst = 4 + Math.floor(aiRand() * 8);
          }
          fire = true;
        } else {
          fire = true;
        }
      }
      s.aiming = dist > 40 && !moving;
      // Aim error in degrees: ~0.25 deg at 50 m, ~0.45 deg at 200 m for an average soldier.
      const extraErr = (1.0 - this.skill * 0.6) * this.personality.aimError * (1 + s.injury.suppression * 2) * (moving ? 2 : 1) * (0.5 + dist / 250) * 0.5;
      if (s.trigger(fire, ctx, extraErr)) {
        if (w.spec.mode !== 'auto') this.shotWait = 0.6 + aiRand() * 1.4 * (1.2 - this.skill);
        else {
          this.burst--;
          if (this.burst <= 0) this.shotWait = 0.4 + aiRand() * 0.8;
        }
        if (aiRand() < 0.3) this.aimOffset.multiplyScalar(0.6);
      }
    } else if (this.suppressAt && this.suppressFire(dt, ctx, moving)) {
      // firing at the last known enemy position
    } else {
      s.trigger(false, ctx);
      s.aiming = false;
      s.pitch *= 1 - Math.min(1, dt * 2);
      if (!this.targetVisible && this.target) {
        // Look toward the last known enemy position.
        const to = this.lastSeen.clone().sub(s.pos);
        s.yaw += clamp(wrapRad(Math.atan2(-to.x, -to.z) - s.yaw), -2 * dt, 2 * dt);
      } else if (this.cover && moveTo && Math.hypot(this.cover.x - s.pos.x, this.cover.z - s.pos.z) < 1.5) {
        s.yaw += clamp(wrapRad(Math.atan2(-this.cover.nx, -this.cover.nz) - s.yaw), -2 * dt, 2 * dt);
      }
      if (s.weapon.ammo < s.weapon.spec.magazine * 0.5 && !s.weapon.reloading) s.reload();
    }
  }
}
