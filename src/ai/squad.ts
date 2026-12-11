// Infantry squads: a leader, two fire teams and an MG team acting together.
// - Contact reports: when one man sees the enemy, the whole squad knows where.
// - Attacking: each squad picks its own approach to each objective (personality.ts): straight in,
//   round the left or right flank, wait and then go, or hold back part way as a base of fire and go
//   in later; start times, pauses, bound lengths and the assault distance all vary, so no two battles
//   play alike. The squad moves in formation behind its leader until contact, then bounds: one fire
//   team advances from cover to cover while the other, with the machine gun, holds and suppresses the
//   last known enemy positions; the teams swap every so often. Close to the objective everyone assaults.
// - Defending: men spread over the cover around the position; the MG covers the main threat.
// - A squad worn down to two men falls back and joins another squad.
import { Vector3 } from 'three';
import { InfantryClass } from '../sim/infantry';
import type { Faction } from '../sim/ballistics';
import type { BattleContext, Combatant } from '../entities/types';
import type { NavPoint } from '../world/nav';
import { aiPick, aiRand, aiRange, Approach, APPROACHES, sideTemper } from './personality';
import { isThreat, type AIOrder, type SoldierAI } from './soldierAI';

export type SquadState = 'advance' | 'bound' | 'assault' | 'hold' | 'regroup';

let nextSquad = 1;

/** How a squad goes about taking one objective. */
export interface SquadPlan {
  /** Objective the plan was made for. */
  key: string;
  approach: Approach;
  /** Flank point or base-of-fire position on the way, or null (straight in). */
  via: NavPoint | null;
  viaReached: boolean;
  /** Do not move off before this time (waiting squads, staggered starts). */
  startAt: number;
  /** Base of fire: hold at `via` until this time, then go in. */
  holdUntil: number;
  /** Give the flank up and go straight in after this time (blocked, too slow). */
  giveUpAt: number;
  /** Distance from the objective centre at which the squad assaults. */
  assaultR: number;
  /** Where the squad waits before it starts. */
  waitAt: NavPoint;
  /** Turn of the men's spots round the objective (random per plan). */
  spotTurn: number;
  /** Closest the leader has come to the objective, and when (stalled bounding turns into an assault). */
  bestD: number;
  bestAt: number;
  /** How long a stalled bound is tolerated before the squad goes in anyway (s). */
  patience: number;
  /** Stalled too long under fire: assault now. */
  rush: boolean;
}

function pathLength(from: NavPoint, path: NavPoint[] | null): number {
  if (!path) return Infinity;
  let d = 0, a = from;
  for (const p of path) {
    d += Math.hypot(p.x - a.x, p.z - a.z);
    a = p;
  }
  return d;
}

export class Squad {
  readonly id = nextSquad++;
  readonly members: SoldierAI[] = [];
  order: AIOrder | null = null;
  state: SquadState = 'advance';
  /** Most recent enemy contact known to the squad. */
  contact: { target: Combatant; pos: Vector3; t: number } | null = null;
  /** Current plan for the objective (rolled when the objective changes). */
  plan: SquadPlan | null = null;
  private moving = 0;
  private swapTimer = 0;
  private think = aiRand();
  /** Halt on the march (a random pause) until this time. */
  private pauseUntil = 0;
  private nextPauseCheck = 0;
  /** Where a depleted squad falls back to (set by the battle). */
  rally: { x: number; z: number } | null = null;
  /** Extra turn of a man's spot after he reported he cannot reach it. */
  private readonly shift = new Map<SoldierAI, number>();

  constructor(readonly faction: Faction, readonly name: string) {}

  get alive(): SoldierAI[] {
    return this.members.filter((m) => m.s.alive);
  }

  get leader(): SoldierAI | null {
    const a = this.alive;
    return a.find((m) => m.s.cls === InfantryClass.SquadLeader) ?? a[0] ?? null;
  }

  add(ai: SoldierAI): void {
    this.members.push(ai);
    ai.squad = this;
    ai.team = this.members.length % 2;
  }

  /** A man cannot reach his place: give him another one next time orders go out. */
  reportStuck(m: SoldierAI): void {
    this.shift.set(m, (this.shift.get(m) ?? 0) + 1);
    this.think = Math.min(this.think, 0.1);
    // a flank route that gets men stuck is given up: straight in instead
    if (this.plan && this.plan.via && !this.plan.viaReached && (this.shift.get(m) ?? 0) >= 2) this.plan.viaReached = true;
  }

  /** Rolls how this squad will take the objective `o`, starting from `from`. */
  makePlan(ctx: BattleContext, o: AIOrder, from: NavPoint): SquadPlan {
    const temper = sideTemper(ctx, this.faction);
    const agg = temper.aggression;
    const t = ctx.time;
    const plan: SquadPlan = {
      key: `${o.x.toFixed(0)},${o.z.toFixed(0)},${o.mode}`,
      approach: 'direct', via: null, viaReached: true,
      startAt: t + aiRange(0, 8) / agg,
      holdUntil: 0, giveUpAt: Infinity,
      assaultR: o.radius + aiRange(28, 55) * Math.min(1.3, agg),
      waitAt: { x: from.x, z: from.z },
      spotTurn: aiRange(0, Math.PI * 2),
      bestD: Infinity, bestAt: t, patience: aiRange(60, 120) / agg, rush: false,
    };
    if (o.mode !== 'attack') return plan;
    const dx = o.x - from.x, dz = o.z - from.z;
    const D = Math.hypot(dx, dz);
    let approach = aiPick(APPROACHES, temper.approachWeights);
    if ((approach === 'left' || approach === 'right') && D < 110) approach = 'direct';
    if (approach === 'base' && D < plan.assaultR + 40) approach = 'direct';
    plan.approach = approach;
    const ux = dx / (D || 1), uz = dz / (D || 1);
    const nav = ctx.world.nav;
    const usable = (p: NavPoint | null): NavPoint | null => {
      if (!p) return null;
      const q = nav ? nav.nearestFree(p.x, p.z, 6) : p;
      if (!q || ctx.world.heightAt(q.x, q.z) < ctx.world.terrain.waterLevel + 0.3) return null;
      if (!nav) return q;
      // the detour must be walkable and not much longer than the straight route
      const direct = pathLength(from, nav.findPath(from, o, 25000));
      const leg1 = pathLength(from, nav.findPath(from, q, 25000));
      const leg2 = pathLength(q, nav.findPath(q, o, 25000));
      if (!isFinite(leg1) || !isFinite(leg2)) return null;
      return isFinite(direct) && leg1 + leg2 > direct * 1.7 + 60 ? null : q;
    };
    if (approach === 'left' || approach === 'right') {
      // a point out to the side (left = up x forward), a little over half way: the squad swings round and comes in from there
      const side = approach === 'left' ? 1 : -1;
      const along = D * aiRange(0.45, 0.65);
      for (const k of [1, 0.6]) {
        const off = Math.min(D * 0.45, aiRange(45, 110)) * k;
        const via = usable({ x: from.x + ux * along + uz * side * off, z: from.z + uz * along - ux * side * off });
        if (via) {
          plan.via = via;
          break;
        }
      }
      if (plan.via) {
        plan.viaReached = false;
        plan.giveUpAt = t + aiRange(80, 150);
      } else plan.approach = 'direct';
    } else if (approach === 'base') {
      const along = Math.max(0, D - plan.assaultR - aiRange(40, 110));
      const via = usable({ x: from.x + ux * along, z: from.z + uz * along });
      if (via) {
        plan.via = via;
        plan.viaReached = false;
        plan.holdUntil = t + aiRange(40, 100) / agg;
        plan.giveUpAt = plan.holdUntil + 60;
      } else plan.approach = 'direct';
    } else if (approach === 'wait') {
      plan.startAt = t + aiRange(12, 40) / agg;
    }
    return plan;
  }

  update(dt: number, ctx: BattleContext): void {
    this.think -= dt;
    this.swapTimer -= dt;
    if (this.think > 0) return;
    this.think = 1;
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.members[i].s.alive) this.members.splice(i, 1);
    const men = this.members;
    if (!men.length) return;
    const lead = this.leader!;
    const t = ctx.time;
    // Contact reports: whoever sees the enemy tells the others.
    for (const m of men) {
      if (m.target && m.targetVisible && m.target.alive && isThreat(m.target)) {
        this.contact = { target: m.target, pos: m.target.center.clone(), t };
        break;
      }
    }
    if (this.contact && (!this.contact.target.alive || !isThreat(this.contact.target) || t - this.contact.t > 40)) this.contact = null;
    if (this.contact) for (const m of men) m.hearContact(this.contact.target, this.contact.pos, t);
    const o = this.order;
    // A new objective: a new plan.
    if (o) {
      const key = `${o.x.toFixed(0)},${o.z.toFixed(0)},${o.mode}`;
      if (!this.plan || this.plan.key !== key) this.plan = this.makePlan(ctx, o, { x: lead.s.pos.x, z: lead.s.pos.z });
    } else this.plan = null;
    const plan = this.plan;
    const recentContact = !!this.contact && t - this.contact.t < 20;
    // Where the squad is heading now: the flank / base-of-fire point first, then the objective.
    let goal: AIOrder | null = o;
    let holding = false;
    if (o && plan && o.mode === 'attack') {
      if (plan.via && !plan.viaReached) {
        const dv = Math.hypot(plan.via.x - lead.s.pos.x, plan.via.z - lead.s.pos.z);
        if (plan.approach === 'base') {
          if (dv < 20) holding = true; // in position: base of fire until it is time to go
          if (t > plan.holdUntil || t > plan.giveUpAt) plan.viaReached = true;
        } else if (dv < 25 || t > plan.giveUpAt) plan.viaReached = true;
        if (!plan.viaReached) goal = { x: plan.via.x, z: plan.via.z, radius: 15, mode: holding ? 'defend' : 'attack' };
      }
      if (t < plan.startAt && !recentContact) {
        holding = true;
        goal = { x: plan.waitAt.x, z: plan.waitAt.z, radius: 10, mode: 'defend' };
      }
    }
    // State
    if (men.length <= 2 && this.rally && o?.mode === 'attack') this.state = 'regroup';
    else if (!o) this.state = 'hold';
    else if (o.mode === 'defend' || holding) this.state = 'hold';
    else {
      const d = Math.hypot(o.x - lead.s.pos.x, o.z - lead.s.pos.z);
      // A bound that has gained nothing for a while (pinned at a river bank by a machine gun) is not
      // kept up for ever: once the flank or base-of-fire phase is over, the squad goes in.
      if (plan) {
        if (d < plan.bestD - 10) {
          plan.bestD = d;
          plan.bestAt = t;
        } else if (recentContact && plan.viaReached && men.length >= 3 && d < plan.assaultR + 70 && t - plan.bestAt > plan.patience) plan.rush = true;
      }
      if (d < (plan?.assaultR ?? o.radius + 35) || plan?.rush) {
        this.state = 'assault';
        goal = o;
      } else if (recentContact) this.state = 'bound';
      else this.state = 'advance';
    }
    // A short halt on the march now and then (a look round, a breather), not under fire.
    if (this.state === 'advance' && t > this.nextPauseCheck) {
      this.nextPauseCheck = t + aiRange(8, 20);
      if (aiRand() < 0.22) this.pauseUntil = t + aiRange(3, 9);
    }
    const paused = this.state === 'advance' && t < this.pauseUntil;
    // Orders to the men
    const suppressAt = this.contact && t - this.contact.t < 25 ? this.contact.pos : null;
    if (this.state === 'bound' && this.swapTimer <= 0) {
      this.moving = 1 - this.moving;
      this.swapTimer = aiRange(8, 20) / sideTemper(ctx, this.faction).aggression;
    }
    const turn = plan?.spotTurn ?? 0;
    // On a beach men wade ashore on (TerrainDef.wadeDepth), the water and the open wet sand are no place to
    // stop: nobody halts or stays behind as cover there, everyone keeps going for the shore.
    const ter = ctx.world.terrain;
    const onOpenBeach = (m: SoldierAI): boolean => ter.openBeach
      ? ter.openBeach(m.s.pos.x, m.s.pos.z)
      : ter.wadeDepth !== undefined && ctx.world.heightAt(m.s.pos.x, m.s.pos.z) < ter.waterLevel + 1.8;
    men.forEach((m, i) => {
      if (m.playerLed) return;
      // Each man takes his own spot around where the squad is going.
      const g = goal;
      const a = i * 2.4 + turn + (this.shift.get(m) ?? 0) * 1.9;
      const mo = g ? { ...g, x: g.x + Math.cos(a) * g.radius * 0.4, z: g.z + Math.sin(a) * g.radius * 0.4 } : null;
      m.leader = null;
      m.suppressAt = null;
      m.holdPosition = false;
      const mg = m.s.cls === InfantryClass.MachineGunner;
      switch (this.state) {
        case 'advance':
          m.order = mo;
          if (m !== lead) m.leader = lead.s;
          if (paused && !onOpenBeach(m)) m.holdPosition = true;
          break;
        case 'bound': {
          m.order = mo;
          const covering = (mg || m.team !== this.moving) && !onOpenBeach(m);
          if (covering) {
            m.holdPosition = true;
            if (mg || aiRand() < 0.3) m.suppressAt = suppressAt;
          }
          break;
        }
        case 'assault':
          m.order = mo;
          m.grenadeEager = true;
          if (mg) m.suppressAt = suppressAt;
          break;
        case 'hold':
          m.order = mo;
          // a base of fire: the MG and some riflemen keep the enemy's heads down
          if (mg || (holding && suppressAt && aiRand() < 0.5)) m.suppressAt = suppressAt;
          break;
        case 'regroup':
          m.order = this.rally ? { x: this.rally.x, z: this.rally.z, radius: 15, mode: 'defend' } : mo;
          break;
      }
    });
  }
}
