import { afterEach, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Soldier } from '../src/entities/soldier';
import { Faction } from '../src/sim/ballistics';
import { InfantryClass } from '../src/sim/infantry';
import { aimAngles, isThreat, SoldierAI } from '../src/ai/soldierAI';
import { Squad } from '../src/ai/squad';
import { rollPersonality, seededRandom, setAIRandom } from '../src/ai/personality';
import type { BattleContext, Combatant } from '../src/entities/types';

const DEG = Math.PI / 180;

/** Angle (deg) between where a soldier looks and the line from his eye to a point. */
function offAngle(s: Soldier, p: Vector3): number {
  const to = p.clone().sub(s.eye()).normalize();
  return Math.acos(Math.min(1, s.lookDir().dot(to))) / DEG;
}

describe('AI aim at targets at another height (Bzura bridge)', () => {
  // German MG prone on the south bank by the bridge, Polish rifleman up the north bank across the river.
  const cases = [
    { name: 'up the far bank, 34 m', shooter: [-6, 2.6, 43], target: [20, 4.4, 65] },
    { name: 'down from the village slope, 200 m', shooter: [40, 12, 240], target: [0, 1.5, 45] },
    { name: 'from the river meadow to the bridge deck, 60 m', shooter: [-50, 0.8, 20], target: [0, 4.2, -5] },
    { name: 'point blank, below', shooter: [0, 4, 0], target: [3, 1, 2] },
  ];
  for (const c of cases) {
    it(`points at the body: ${c.name}`, () => {
      const s = new Soldier(Faction.Germany, InfantryClass.MachineGunner);
      s.spawnAt(c.shooter[0], c.shooter[1], c.shooter[2], 0);
      const t = new Soldier(Faction.Poland, InfantryClass.Rifleman);
      t.spawnAt(c.target[0], c.target[1], c.target[2], 0);
      const body = t.center.clone().setY(t.center.y + 0.35);
      const eye = s.eye();
      const dist = body.distanceTo(eye);
      const allowed = Math.atan2(0.5, dist) / DEG + 0.45;
      // usual small offset, a large stale one above (a roof, the deck rail) and one far below
      for (const off of [new Vector3(0.2, 0.2, -0.1), new Vector3(0, 8, 0), new Vector3(0.1, -6, 0)]) {
        const a = aimAngles(eye, body.clone().add(off), body, 0.5);
        s.yaw = a.yaw;
        s.pitch = a.pitch;
        expect(offAngle(s, body)).toBeLessThan(allowed);
      }
    });
  }

  it('never pitches above what the target needs plus a little', () => {
    const eye = new Vector3(0, 3, 0);
    const body = new Vector3(0, 5, -34);
    const need = Math.atan2(body.y + 0.5 - eye.y, 34);
    const a = aimAngles(eye, body.clone().setY(60), body, 0.5);
    expect(a.pitch).toBeLessThanOrEqual(need + 0.5 * DEG);
    expect(a.pitch).toBeGreaterThan(0);
  });
});

describe('AI target choice', () => {
  const vehicle = (seats: (boolean | null)[], at: Vector3): Combatant =>
    ({ id: 900, kind: 'vehicle', faction: Faction.Poland, alive: true, name: 'Sokol 600', center: at, boundRadius: 1, seats } as unknown as Combatant);

  it('an empty parked vehicle is no threat, a crewed one is', () => {
    expect(isThreat(vehicle([null, null], new Vector3()))).toBe(false);
    expect(isThreat(vehicle([true, null], new Vector3()))).toBe(true);
  });

  it('shoots at the enemy soldier, not the empty motorcycle in front of him', () => {
    const s = new Soldier(Faction.Germany, InfantryClass.MachineGunner);
    s.spawnAt(-6, 2.6, 43, Math.atan2(-40, -26)); // facing the far bank
    const man = new Soldier(Faction.Poland, InfantryClass.Rifleman);
    man.spawnAt(34, 4.5, 69, 0);
    const bike = vehicle([null, null], new Vector3(18, 4.8, 65));
    const ctx = {
      time: 10,
      combatants: () => [s, bike, man],
      world: { visibility: () => 1000, col: { lineOfSight: () => true } },
    } as unknown as BattleContext;
    const ai = new SoldierAI(s, 0.6);
    (ai as unknown as { perceive(c: BattleContext): void }).perceive(ctx);
    expect(ai.target).toBe(man);
  });
});

describe('every battle plays differently', () => {
  afterEach(() => setAIRandom(null));

  it('soldiers differ in accuracy, reactions and nerve', () => {
    setAIRandom(seededRandom(7));
    const ps = Array.from({ length: 30 }, () => rollPersonality(0.55));
    const spread = (k: 'aimError' | 'reaction' | 'courage') => Math.max(...ps.map((p) => p[k])) - Math.min(...ps.map((p) => p[k]));
    expect(spread('aimError')).toBeGreaterThan(0.2);
    expect(spread('reaction')).toBeGreaterThan(0.2);
    expect(spread('courage')).toBeGreaterThan(0.1);
  });

  it('squads choose different approaches and start times, flanks are off the direct line', () => {
    const order = { x: 0, z: 400, radius: 40, mode: 'attack' as const };
    const approaches = new Set<string>();
    const starts = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      setAIRandom(seededRandom(seed));
      const ctx = { time: 0, world: { nav: null, heightAt: () => 5, terrain: { waterLevel: 0 } } } as unknown as BattleContext;
      const plan = new Squad(Faction.Poland, 'test').makePlan(ctx, order, { x: 0, z: 0 });
      approaches.add(plan.approach);
      starts.add(Math.round(plan.startAt));
      if (plan.approach === 'left' || plan.approach === 'right') {
        expect(Math.abs(plan.via!.x)).toBeGreaterThan(20);
        expect(Math.sign(plan.via!.x)).toBe(plan.approach === 'left' ? 1 : -1);
      }
      expect(plan.assaultR).toBeGreaterThan(order.radius);
    }
    expect(approaches.size).toBeGreaterThanOrEqual(4);
    expect(starts.size).toBeGreaterThan(3);
  });

  it('the same seed gives the same plan (injectable for tests)', () => {
    const ctx = { time: 0, world: { nav: null, heightAt: () => 5, terrain: { waterLevel: 0 } } } as unknown as BattleContext;
    const order = { x: 0, z: 400, radius: 40, mode: 'attack' as const };
    setAIRandom(seededRandom(99));
    const a = new Squad(Faction.Poland, 'a').makePlan(ctx, order, { x: 0, z: 0 });
    setAIRandom(seededRandom(99));
    const b = new Squad(Faction.Poland, 'b').makePlan({ ...ctx } as BattleContext, order, { x: 0, z: 0 });
    expect(b.approach).toBe(a.approach);
    expect(b.startAt).toBeCloseTo(a.startAt);
  });
});
