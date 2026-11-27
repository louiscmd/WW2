// Mission and objective logic: capture zones, destroy objectives, time limits and tickets.
// Pure state machine so it can be unit-tested and later run on a multiplayer server.
import { Faction, opponent } from './ballistics';

export interface ZoneDef {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  /** Seconds for one soldier to take a neutral zone. */
  captureTime: number;
}

export interface ZoneState {
  def: ZoneDef;
  owner: Faction;
  /** -1 = fully Polish, +1 = fully German. */
  control: number;
  contested: boolean;
  locked: boolean;
}

export function newZone(def: ZoneDef, owner: Faction): ZoneState {
  return {
    def, owner,
    control: owner === Faction.Poland ? -1 : owner === Faction.Germany ? 1 : 0,
    contested: false, locked: false,
  };
}

/** Updates a zone from the number of living soldiers of each side inside it. */
export function updateZone(z: ZoneState, countPL: number, countDE: number, dt: number): void {
  if (z.locked) return;
  z.contested = countPL > 0 && countDE > 0;
  if (z.contested || (countPL === 0 && countDE === 0)) return;
  const n = Math.max(countPL, countDE);
  const rate = (Math.sqrt(Math.min(n, 4)) / z.def.captureTime) * dt;
  if (countDE > 0) {
    z.control = Math.min(1, z.control + rate);
    if (z.owner === Faction.Poland && z.control >= 0) z.owner = Faction.None;
    if (z.control >= 1) z.owner = Faction.Germany;
  } else {
    z.control = Math.max(-1, z.control - rate);
    if (z.owner === Faction.Germany && z.control <= 0) z.owner = Faction.None;
    if (z.control <= -1) z.owner = Faction.Poland;
  }
}

export type ObjectiveKind = 'capture' | 'destroy' | 'protect';

export interface Objective {
  id: string;
  kind: ObjectiveKind;
  label: string;
  /** Faction that must complete it. */
  side: Faction;
  zone?: ZoneState;
  /** destroy: number of targets to destroy; protect: number that may be lost before failing. */
  required?: number;
  progress: number;
  done: boolean;
  failed: boolean;
}

export interface MissionConfig {
  attacker: Faction;
  timeLimitS: number;
  /** Reinforcement tickets per faction (keyed by Faction). */
  tickets: Record<number, number>;
  /** Capture zones are unlocked one after another. */
  sequential: boolean;
}

export interface MissionResult {
  winner: Faction;
  reason: string;
}

export class Mission {
  readonly cfg: MissionConfig;
  readonly objectives: Objective[] = [];
  timeLeft: number;
  tickets: Record<number, number>;
  result: MissionResult | null = null;
  elapsed = 0;

  constructor(cfg: MissionConfig) {
    this.cfg = cfg;
    this.timeLeft = cfg.timeLimitS;
    this.tickets = { ...cfg.tickets };
  }

  get defender(): Faction {
    return opponent(this.cfg.attacker);
  }

  addCapture(def: ZoneDef, initialOwner: Faction, label?: string): Objective {
    const zone = newZone(def, initialOwner);
    const o: Objective = { id: def.id, kind: 'capture', label: label ?? `Capture ${def.name}`, side: this.cfg.attacker, zone, progress: 0, done: false, failed: false };
    this.objectives.push(o);
    this.relock();
    return o;
  }

  addDestroy(id: string, label: string, side: Faction, required: number): Objective {
    const o: Objective = { id, kind: 'destroy', label, side, required, progress: 0, done: false, failed: false };
    this.objectives.push(o);
    return o;
  }

  addProtect(id: string, label: string, side: Faction, maxLosses: number): Objective {
    const o: Objective = { id, kind: 'protect', label, side, required: maxLosses, progress: 0, done: false, failed: false };
    this.objectives.push(o);
    return o;
  }

  get captures(): Objective[] {
    return this.objectives.filter((o) => o.kind === 'capture');
  }

  /** The capture objective currently in play (sequential missions). */
  get activeCapture(): Objective | undefined {
    return this.captures.find((o) => !o.done);
  }

  private relock(): void {
    if (!this.cfg.sequential) return;
    const active = this.activeCapture;
    for (const o of this.captures) if (o.zone) o.zone.locked = o !== active;
  }

  /** counts(zoneId) -> soldiers of each side inside the zone. */
  update(dt: number, counts: (z: ZoneDef) => { pl: number; de: number }): void {
    if (this.result) return;
    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    for (const o of this.captures) {
      if (!o.zone || o.done) continue;
      const c = counts(o.zone.def);
      updateZone(o.zone, c.pl, c.de, dt);
      o.progress = this.cfg.attacker === Faction.Germany ? (o.zone.control + 1) / 2 : (1 - o.zone.control) / 2;
      if (o.zone.owner === this.cfg.attacker) {
        o.done = true;
        o.progress = 1;
        o.zone.locked = true;
        this.tickets[this.cfg.attacker] += 10; // reinforcements for taking ground
        this.relock();
      }
    }
    this.checkEnd();
  }

  /** Called when a unit of `faction` is killed or destroyed. tag identifies destroy/protect targets. */
  onLoss(faction: Faction, tag?: string): void {
    if (this.result) return;
    this.tickets[faction] = Math.max(0, this.tickets[faction] - 1);
    if (tag) {
      for (const o of this.objectives) {
        if (o.id !== tag || o.done || o.failed) continue;
        if (o.kind === 'destroy' && faction !== o.side) {
          o.progress++;
          if (o.progress >= (o.required ?? 1)) o.done = true;
        } else if (o.kind === 'protect' && faction === o.side) {
          o.progress++;
          if (o.progress > (o.required ?? 0)) o.failed = true;
        }
      }
    }
    this.checkEnd();
  }

  private finish(winner: Faction, reason: string): void {
    this.result = { winner, reason };
  }

  private checkEnd(): void {
    if (this.result) return;
    const att = this.cfg.attacker;
    const def = this.defender;
    const required = this.objectives.filter((o) => o.kind !== 'protect');
    const attackerGoals = required.filter((o) => o.side === att);
    const defenderGoals = required.filter((o) => o.side === def);
    if (this.objectives.some((o) => o.kind === 'protect' && o.failed && o.side === def)) return this.finish(att, 'Defended target lost');
    if (this.objectives.some((o) => o.kind === 'protect' && o.failed && o.side === att)) return this.finish(def, 'Attack force lost');
    if (attackerGoals.length > 0 && attackerGoals.every((o) => o.done)) return this.finish(att, 'All objectives completed');
    if (defenderGoals.length > 0 && defenderGoals.every((o) => o.done)) return this.finish(def, 'All objectives completed');
    if (this.tickets[att] <= 0) return this.finish(def, 'Attackers ran out of reinforcements');
    if (this.tickets[def] <= 0) return this.finish(att, 'Defenders ran out of reinforcements');
    if (this.timeLeft <= 0) {
      if (this.objectives.some((o) => o.kind === 'protect' && o.side === def && !o.failed)) return this.finish(def, 'Held out until time ran out');
      return this.finish(def, 'Time ran out: the attack failed');
    }
  }
}
