// The battle's sound ends with the battle: loops (dive sirens, engines) left running are stopped, far reports still
// on their way are forgotten, a report queued long past its time is not played late, and a pilot who leaves the
// battle silences his siren. Also the knee mortar's launch kind and the shared fetch cache of the building kit.
import { describe, expect, it, vi } from 'vitest';
import { Cache, Vector3 } from 'three';
import { AudioSystem, type EngineHandle } from '../src/core/audio';
import { DIVE, RaidPilotAI } from '../src/ai/raidPilot';
import type { Aircraft } from '../src/entities/aircraft';
import { findWeapon } from '../src/sim/infantry';
import { withSharedFetches } from '../src/world/models';

type Internals = {
  track(h: EngineHandle): EngineHandle;
  pending: { t: number }[];
  flush(now: number): void;
  activity: number;
};

const handle = () => ({ set: vi.fn<EngineHandle['set']>(), stop: vi.fn<EngineHandle['stop']>() });

describe('end of a battle', () => {
  it('stops every loop the battle left running, once', () => {
    const a = new AudioSystem();
    const i = a as unknown as Internals;
    const siren = handle(), engine = handle();
    const s = i.track(siren), e = i.track(engine);
    expect(a.liveLoops).toBe(2);
    e.stop(); // the player's engine, stopped by the battle itself
    expect(a.liveLoops).toBe(1);
    a.endBattle();
    expect(siren.stop).toHaveBeenCalledTimes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(a.liveLoops).toBe(0);
    s.stop();
    expect(siren.stop).toHaveBeenCalledTimes(2); // the handle's own stop guards against a second stop
  });

  it('forgets far reports still on their way and the distant-battle activity', () => {
    const a = new AudioSystem();
    const i = a as unknown as Internals;
    i.pending.push({ t: 5 }, { t: 6 });
    i.activity = 40;
    a.endBattle();
    expect(i.pending.length).toBe(0);
    expect(i.activity).toBe(0);
  });

  it('does not play a far report queued long past its time', () => {
    const a = new AudioSystem();
    const i = a as unknown as Internals;
    i.pending.push({ t: 1 }, { t: 30 });
    i.flush(10); // ten seconds on (a pause): the overdue one is dropped, the future one waits
    expect(i.pending).toEqual([{ t: 30 }]);
    expect(a.stats.dropped).toBe(1);
  });
});

describe('dive bomber pilot leaving the battle', () => {
  it('stops his siren', () => {
    const plane = { spec: { bombs: [] } } as unknown as Aircraft;
    const pilot = new RaidPilotAI(plane, DIVE, new Vector3(), 0, 10, () => 0.5);
    const siren = handle();
    (pilot as unknown as { siren: EngineHandle | null }).siren = siren;
    pilot.dispose();
    pilot.dispose();
    expect(siren.stop).toHaveBeenCalledTimes(1);
  });
});

describe('Type 89 knee mortar', () => {
  it('throws its shell as a mortar, not a rocket', () => {
    expect(findWeapon('type89').launch).toBe('mortar');
    expect(findWeapon('bazooka').launch ?? 'rocket').toBe('rocket');
    expect(findWeapon('panzerfaust').launch ?? 'rocket').toBe('rocket');
  });
});

describe('shared fetches while loading the building kit', () => {
  it('turns three\'s file cache on for the load only, and empties it after', async () => {
    expect(Cache.enabled).toBe(false);
    let inner = false;
    await Promise.all([
      withSharedFetches(async () => {
        Cache.add('a', 1);
        await new Promise((r) => setTimeout(r, 5));
        inner = Cache.enabled;
      }),
      withSharedFetches(async () => {
        expect(Cache.enabled).toBe(true);
      }),
    ]);
    expect(inner).toBe(true); // still on while another load is running
    expect(Cache.enabled).toBe(false);
    expect(Cache.get('a')).toBeUndefined();
  });
  it('turns it off again when the load fails', async () => {
    await expect(withSharedFetches(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(Cache.enabled).toBe(false);
  });
});
