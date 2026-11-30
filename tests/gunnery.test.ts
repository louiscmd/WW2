// Long-range fire of the AI: machine guns walk their bursts in, the point of aim is the chest (not the
// neck), a crew behind a breastwork is a head-and-shoulders target, and a man far off takes time to find.
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Faction } from '../src/sim/ballistics';
import { InfantryClass } from '../src/sim/infantry';
import { findEmplaced, firstLayDeg, settledLayDeg, walkIn, walkInFactor } from '../src/sim/emplaced';
import { headPoint, sightPicture, spotTime, torsoPoint } from '../src/ai/soldierAI';
import { seededRandom } from '../src/ai/personality';
import { Soldier } from '../src/entities/soldier';

const DEG = Math.PI / 180;

function normal(r: () => number): () => number {
  return () => {
    let u = 0;
    while (u === 0) u = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  };
}

/** A man crouching (as the crews of the Polish guns) or prone (the MG 34 crews), facing +Z toward the gun at the origin. */
function target(stance: 'crouch' | 'prone', range: number): Soldier {
  const s = new Soldier(Faction.Poland, InfantryClass.MachineGunner);
  s.spawnAt(0, 0, -range, Math.PI);
  s.setStance(stance);
  s.stanceBlend = 1;
  s.proneBlend = stance === 'prone' ? 1 : 0;
  return s;
}

/**
 * Fires `bursts` bursts of `rounds` from a gun laid by an AI of `skill` at the man's chest from `range`
 * metres (eye 0.6 m up), as src/ai/gunnerAI.ts and src/entities/emplacedGun.ts do: the laying error of the
 * burst, walked in after each, plus the tripod's cone and the gunner's tremor round by round.
 * Returns the hits by burst and by body zone.
 */
function duel(stance: 'crouch' | 'prone', range: number, skill: number, seed: number, bursts = 15, rounds = 10): { byBurst: number[]; zones: Record<string, number> } {
  const r = seededRandom(seed);
  const n = normal(r);
  const spec = findEmplaced('mg34_lafette');
  const man = target(stance, range);
  const eye = new Vector3(0, 0.6, 0);
  const aim = torsoPoint(man);
  const base = aim.clone().sub(eye).normalize();
  const yaw0 = Math.atan2(-base.x, -base.z), pitch0 = Math.asin(base.y);
  let ey = n() * firstLayDeg(skill, range), ep = n() * firstLayDeg(skill, range);
  const byBurst: number[] = [];
  const zones: Record<string, number> = {};
  for (let b = 0; b < bursts; b++) {
    let hits = 0;
    for (let i = 0; i < rounds; i++) {
      const cone = (spec.dispersionDeg + (1 - skill) * 0.25) * DEG * Math.min(2.5, Math.abs(n())) * 0.7;
      const a = r() * Math.PI * 2;
      const yaw = yaw0 + ey * DEG + Math.cos(a) * cone, pitch = pitch0 + ep * DEG + Math.sin(a) * cone;
      const dir = new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      const hit = man.raycast(eye, dir, range + 10);
      if (hit) {
        hits++;
        zones[hit.zone] = (zones[hit.zone] ?? 0) + 1;
      }
    }
    byBurst.push(hits);
    ey = walkIn(ey, skill, range, n);
    ep = walkIn(ep, skill, range, n, ep > settledLayDeg(skill, range));
  }
  return { byBurst, zones };
}

describe('machine-gun laying error at range', () => {
  it('grows with the range in angle (a small target far off is harder to lay on) and with a poorer gunner', () => {
    expect(firstLayDeg(0.6, 250)).toBeGreaterThan(firstLayDeg(0.6, 50));
    expect(firstLayDeg(0.3, 250)).toBeGreaterThan(firstLayDeg(0.8, 250));
    expect(settledLayDeg(0.6, 300)).toBeGreaterThan(settledLayDeg(0.6, 100));
    expect(settledLayDeg(0.6, 250)).toBeLessThan(firstLayDeg(0.6, 250) * 0.6);
    // in metres at the target: the first burst at 250 m is off by a couple of metres, at 50 m by a hand's breadth
    expect(Math.tan(firstLayDeg(0.6, 250) * DEG) * 250).toBeGreaterThan(1.5);
    expect(Math.tan(firstLayDeg(0.6, 50) * DEG) * 50).toBeLessThan(0.75);
  });

  it('the strikes are read worse far off: less of the error is corrected each burst', () => {
    expect(walkInFactor(300)).toBeGreaterThan(walkInFactor(50));
    expect(walkInFactor(2000)).toBeLessThan(1);
  });

  it('a burst high over the target is corrected less than one whose strikes are seen short', () => {
    const zero = (): number => 0;
    expect(walkIn(1, 0.6, 250, zero, true)).toBeGreaterThan(walkIn(1, 0.6, 250, zero, false));
    expect(walkIn(1, 0.6, 250, zero, true)).toBeLessThan(1);
  });

  it('walking in converges on the settled error, never to zero', () => {
    const n = normal(seededRandom(7));
    let sum = 0, sumSq = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      let e = 2; // well off
      for (let b = 0; b < 40; b++) e = walkIn(e, 0.6, 250, n);
      sum += e;
      sumSq += e * e;
    }
    const sd = Math.sqrt(sumSq / N - (sum / N) ** 2);
    expect(Math.abs(sum / N)).toBeLessThan(0.1);
    expect(sd).toBeGreaterThan(settledLayDeg(0.6, 250) * 0.8);
    expect(sd).toBeLessThan(settledLayDeg(0.6, 250) * 1.25);
  });

  it('the MG 34 cone on the Lafette is small but not nil', () => {
    const d = findEmplaced('mg34_lafette').dispersionDeg;
    expect(d).toBeGreaterThan(0.03);
    expect(Math.tan(d * DEG) * 250).toBeLessThan(0.6);
  });
});

describe('a machine gun against a crew at 150-300 m', () => {
  const runs = 300;
  for (const range of [170, 250, 300]) {
    it(`walks its bursts in at ${range} m: the first rarely hits, later ones do`, () => {
      let first = 0, later = 0, firstHitBurst = 0, everHit = 0;
      const zones: Record<string, number> = {};
      for (let k = 0; k < runs; k++) {
        const d = duel('crouch', range, 0.6, 100 + k);
        if (d.byBurst[0] > 0) first++;
        if (d.byBurst.slice(5).some((h) => h > 0)) later++;
        const fb = d.byBurst.findIndex((h) => h > 0);
        if (fb >= 0) {
          everHit++;
          firstHitBurst += fb;
        }
        for (const [z, c] of Object.entries(d.zones)) zones[z] = (zones[z] ?? 0) + c;
      }
      // the first burst finds the man in a minority of duels; after walking in, most bursts series do
      expect(first / runs).toBeLessThan(0.35);
      expect(later / runs).toBeGreaterThan(first / runs);
      expect(everHit / runs).toBeGreaterThan(0.4);
      // on average the first hit comes bursts (seconds) into the duel, not with the first rounds
      expect(firstHitBurst / Math.max(1, everHit)).toBeGreaterThan(1.2);
      // laid on the chest: few rounds strike the head
      const total = Object.values(zones).reduce((a, b) => a + b, 0);
      expect(total).toBeGreaterThan(0);
      expect((zones.head ?? 0) / total).toBeLessThan(0.2);
    });
  }
});

describe('point of aim and what shows over cover', () => {
  it('lays on the chest of a crouching or prone man, below his head', () => {
    for (const stance of ['crouch', 'prone'] as const) {
      const s = target(stance, 100);
      const chest = torsoPoint(s);
      const head = headPoint(s);
      expect(head.y - chest.y).toBeGreaterThan(stance === 'prone' ? 0.12 : 0.4);
      // the old point (centre + 0.4 m) was at the neck of a crouching man
      if (stance === 'crouch') expect(chest.y).toBeLessThan(s.center.y + 0.25);
      // a ray at the chest point strikes the torso
      const eye = new Vector3(0, chest.y, 0);
      const hit = s.raycast(eye, chest.clone().sub(eye).normalize(), 200);
      expect(hit?.zone === 'torso' || hit?.zone === 'arm').toBe(true);
    }
  });

  it('a crew behind a breastwork shows only the head', () => {
    const s = target('crouch', 200);
    const parapetTop = torsoPoint(s).y + 0.3; // bags up to the shoulders
    const los = (_a: Vector3, b: Vector3): boolean => b.y > parapetTop;
    expect(sightPicture(s, new Vector3(0, 0.6, 0), los)?.exposure).toBe('head');
    // lower bags: the shoulders show, and he lays on them (below the head)
    const low = (_a: Vector3, b: Vector3): boolean => b.y > torsoPoint(s).y + 0.1;
    const pic = sightPicture(s, new Vector3(0, 0.6, 0), low);
    expect(pic?.exposure).toBe('shoulders');
    expect(pic!.point.y).toBeLessThan(headPoint(s).y - 0.15);
    expect(sightPicture(s, new Vector3(0, 0.6, 0), () => true)?.exposure).toBe('full');
    expect(sightPicture(s, new Vector3(0, 0.6, 0), () => false)).toBe(null);
  });

  it('takes seconds to make out a man far off, longer behind cover, less when he fires', () => {
    expect(spotTime(30, 'full', false, 0.6)).toBe(0);
    expect(spotTime(250, 'full', false, 0.6)).toBeGreaterThan(1);
    expect(spotTime(250, 'head', false, 0.6)).toBeGreaterThan(spotTime(250, 'full', false, 0.6));
    expect(spotTime(250, 'head', true, 0.6)).toBeLessThan(spotTime(250, 'head', false, 0.6));
    expect(spotTime(250, 'full', false, 0.9)).toBeLessThan(spotTime(250, 'full', false, 0.3));
  });
});
