import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/math';
import { bombStick, Contact, headingDir, jitterStart, pickTarget, planBarrage } from '../src/game/fireplan';

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('artillery target selection', () => {
  const enemies: Contact[] = [
    // a squad dug in at the bridge
    { x: 0, z: 0, weight: 1 }, { x: 8, z: 5, weight: 1 }, { x: -6, z: 10, weight: 2.5 }, { x: 4, z: -7, weight: 1 },
    // a lone runner far off
    { x: 600, z: 600, weight: 1 },
  ];

  it('is deterministic for a seed and favours clusters', () => {
    const a = pickTarget(new Rng(7), enemies, [], { safeRadius: 40, clusterRadius: 40 });
    const b = pickTarget(new Rng(7), enemies, [], { safeRadius: 40, clusterRadius: 40 });
    expect(a).toEqual(b);
    let atBridge = 0;
    const rng = new Rng(11);
    for (let i = 0; i < 400; i++) {
      const t = pickTarget(rng, enemies, [], { safeRadius: 40, clusterRadius: 40 })!;
      if (dist(t, { x: 0, z: 0 }) < 30) atBridge++;
    }
    expect(atBridge).toBeGreaterThan(330); // cluster weight 5.5 each x4 vs 1
    expect(atBridge).toBeLessThan(400); // but the runner is not ignored
  });

  it('different seeds give different aim points', () => {
    const pts = new Set<string>();
    for (let s = 1; s < 30; s++) {
      const t = pickTarget(new Rng(s), enemies, [], { safeRadius: 40, clusterRadius: 15 })!;
      pts.add(`${t.x.toFixed(1)},${t.z.toFixed(1)}`);
    }
    expect(pts.size).toBeGreaterThan(2);
  });

  it('never aims near the firing side\'s own troops', () => {
    const friendlies = [{ x: 20, z: 0 }]; // friendly patrol right next to the squad
    const rng = new Rng(3);
    for (let i = 0; i < 300; i++) {
      const t = pickTarget(rng, enemies, friendlies, { safeRadius: 40, clusterRadius: 40 });
      expect(t).not.toBeNull();
      expect(dist(t!, friendlies[0])).toBeGreaterThanOrEqual(40);
    }
  });

  it('returns null when nothing qualifies (caller falls back to the authored area)', () => {
    expect(pickTarget(new Rng(1), [], [], { safeRadius: 40, clusterRadius: 40 })).toBeNull();
    expect(pickTarget(new Rng(1), [{ x: 0, z: 0, weight: 1 }], [{ x: 5, z: 5 }], { safeRadius: 40, clusterRadius: 40 })).toBeNull();
  });

  it('prefers the authored sector', () => {
    const two: Contact[] = [{ x: 0, z: 0, weight: 1 }, { x: 1000, z: 0, weight: 1 }];
    const rng = new Rng(5);
    let inSector = 0;
    for (let i = 0; i < 500; i++) {
      const t = pickTarget(rng, two, [], { safeRadius: 30, clusterRadius: 30, prefer: { x: 1000, z: 0, r: 200, bonus: 4 } })!;
      if (t.x > 500) inSector++;
    }
    expect(inSector).toBeGreaterThan(330);
    expect(inSector).toBeLessThan(470);
  });
});

describe('barrage scatter', () => {
  const dir = headingDir(90); // firing towards +X
  const opts = { target: { x: 0, z: 0 }, dir, shells: 8, seconds: 20, radius: 60 };

  it('is deterministic for a seed and varies between seeds', () => {
    expect(planBarrage(new Rng(42), opts)).toEqual(planBarrage(new Rng(42), opts));
    const counts = new Set<number>(), firsts = new Set<string>();
    for (let s = 1; s < 40; s++) {
      const p = planBarrage(new Rng(s), opts);
      counts.add(p.length);
      firsts.add(`${p[0].x.toFixed(0)},${p[0].z.toFixed(0)}`);
    }
    expect(counts.size).toBeGreaterThan(2);
    expect(firsts.size).toBeGreaterThan(20);
  });

  it('opens with ranging rounds that close on the target, then times increase', () => {
    for (let s = 1; s < 30; s++) {
      const p = planBarrage(new Rng(s), opts);
      const ranging = p.filter((i) => i.ranging);
      expect(ranging.length).toBeGreaterThan(0);
      expect(p[0].ranging).toBe(true);
      if (ranging.length > 1) expect(Math.abs(ranging[ranging.length - 1].x)).toBeLessThan(Math.abs(ranging[0].x));
      for (let i = 1; i < p.length; i++) expect(p[i].t).toBeGreaterThan(p[i - 1].t);
    }
  });

  it('fire for effect is an ellipse stretched along the line of fire', () => {
    let sa = 0, sc = 0, n = 0;
    for (let s = 1; s < 300; s++) {
      for (const i of planBarrage(new Rng(s), opts)) {
        if (i.ranging) continue;
        sa += i.x * i.x; // along = X
        sc += i.z * i.z;
        n++;
      }
    }
    const along = Math.sqrt(sa / n), across = Math.sqrt(sc / n);
    expect(along).toBeGreaterThan(across * 1.4);
    expect(along).toBeLessThan(60);
  });

  it('keeps shells out of friendly positions', () => {
    const keepOut = [{ x: 0, z: 15, r: 25 }];
    for (let s = 1; s < 100; s++) {
      for (const i of planBarrage(new Rng(s), { ...opts, keepOut })) expect(dist(i, keepOut[0])).toBeGreaterThanOrEqual(25);
    }
  });
});

describe('bomb sticks and timing', () => {
  it('lays the stick along the run', () => {
    const pts = bombStick(new Rng(9), { x: 100, z: 100 }, 0, 4, 40); // heading north = -Z
    expect(pts).toHaveLength(4);
    for (let i = 1; i < pts.length; i++) expect(pts[i].z).toBeLessThan(pts[i - 1].z);
    for (const p of pts) expect(Math.abs(p.x - 100)).toBeLessThan(50);
    expect(bombStick(new Rng(9), { x: 0, z: 0 }, 90, 3, 30)).toEqual(bombStick(new Rng(9), { x: 0, z: 0 }, 90, 3, 30));
  });

  it('jitters start times inside the window', () => {
    const rng = new Rng(2);
    const seen = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const t = jitterStart(rng, 170, 80);
      expect(t).toBeGreaterThanOrEqual(90);
      expect(t).toBeLessThanOrEqual(250);
      seen.add(Math.round(t));
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(jitterStart(rng, 4, 30)).toBeGreaterThanOrEqual(1);
  });
});
