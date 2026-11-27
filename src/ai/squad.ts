// Infantry squads: a leader, two fire teams and an MG team acting together.
// - Contact reports: when one man sees the enemy, the whole squad knows where.
// - Attacking: the squad moves in formation behind its leader until contact, then bounds: one fire
//   team advances from cover to cover while the other, with the machine gun, holds and suppresses
//   the last known enemy positions; the teams swap every 12-18 s. Close to the objective everyone
//   assaults.
// - Defending: men spread over the cover around the position; the MG covers the main threat.
// - A squad worn down to two men falls back and joins another squad.
import { Vector3 } from 'three';
import { InfantryClass } from '../sim/infantry';
import type { Faction } from '../sim/ballistics';
import type { BattleContext, Combatant } from '../entities/types';
import type { AIOrder, SoldierAI } from './soldierAI';

export type SquadState = 'advance' | 'bound' | 'assault' | 'hold' | 'regroup';

let nextSquad = 1;

export class Squad {
  readonly id = nextSquad++;
  readonly members: SoldierAI[] = [];
  order: AIOrder | null = null;
  state: SquadState = 'advance';
  /** Most recent enemy contact known to the squad. */
  contact: { target: Combatant; pos: Vector3; t: number } | null = null;
  private moving = 0;
  private swapTimer = 0;
  private think = Math.random();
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
    // Contact reports: whoever sees the enemy tells the others.
    for (const m of men) {
      if (m.target && m.targetVisible && m.target.alive) {
        this.contact = { target: m.target, pos: m.target.center.clone(), t: ctx.time };
        break;
      }
    }
    if (this.contact && (!this.contact.target.alive || ctx.time - this.contact.t > 40)) this.contact = null;
    if (this.contact) for (const m of men) m.hearContact(this.contact.target, this.contact.pos, ctx.time);
    const o = this.order;
    // State
    if (men.length <= 2 && this.rally && o?.mode === 'attack') this.state = 'regroup';
    else if (!o) this.state = 'hold';
    else if (o.mode === 'defend') this.state = 'hold';
    else {
      const d = Math.hypot(o.x - lead.s.pos.x, o.z - lead.s.pos.z);
      if (d < o.radius + 35) this.state = 'assault';
      else if (this.contact && ctx.time - this.contact.t < 20) this.state = 'bound';
      else this.state = 'advance';
    }
    // Orders to the men
    const suppressAt = this.contact && ctx.time - this.contact.t < 25 ? this.contact.pos : null;
    if (this.state === 'bound' && this.swapTimer <= 0) {
      this.moving = 1 - this.moving;
      this.swapTimer = 12 + Math.random() * 6;
    }
    men.forEach((m, i) => {
      if (m.playerLed) return;
      // Each man takes his own spot around the squad's objective.
      const a = i * 2.4 + this.id + (this.shift.get(m) ?? 0) * 1.9;
      const mo = o ? { ...o, x: o.x + Math.cos(a) * o.radius * 0.4, z: o.z + Math.sin(a) * o.radius * 0.4 } : null;
      m.leader = null;
      m.suppressAt = null;
      m.holdPosition = false;
      const mg = m.s.cls === InfantryClass.MachineGunner;
      switch (this.state) {
        case 'advance':
          m.order = mo;
          if (m !== lead) m.leader = lead.s;
          break;
        case 'bound': {
          m.order = mo;
          const covering = mg || m.team !== this.moving;
          if (covering) {
            m.holdPosition = true;
            if (mg || Math.random() < 0.3) m.suppressAt = suppressAt;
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
          if (mg) m.suppressAt = suppressAt;
          break;
        case 'regroup':
          m.order = this.rally ? { x: this.rally.x, z: this.rally.z, radius: 15, mode: 'defend' } : mo;
          break;
      }
    });
  }
}
