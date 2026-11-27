// Scripted battle events: timed or conditional happenings that make a mission feel alive (naval
// barrages, a dive-bomber raid, reinforcements, radio reports) plus ambient activity (distant guns,
// smoke from burning buildings). The same director drives story-mode missions.
import { Vector3 } from 'three';
import { audio } from '../core/audio';
import { Faction } from '../sim/ballistics';
import { BZURA, WESTERPLATTE } from '../sim/terrain';
import type { Battle } from './battle';

export interface ScriptedEvent {
  id: string;
  /** Earliest mission time (s). */
  at?: number;
  /** Extra condition, checked once the time has come. */
  when?: (b: Battle) => boolean;
  run: (b: Battle) => void;
  /** Repeat interval in seconds (random 0.6x to 1.4x); omitted = once. */
  repeat?: number;
}

interface Pending extends ScriptedEvent {
  next: number;
  fired: boolean;
}

export class EventDirector {
  private readonly list: Pending[];

  constructor(events: ScriptedEvent[]) {
    this.list = events.map((e) => ({ ...e, next: e.at ?? 0, fired: false }));
  }

  add(e: ScriptedEvent, now: number): void {
    this.list.push({ ...e, next: Math.max(now, e.at ?? now), fired: false });
  }

  update(b: Battle): void {
    if (b.mission.result) return;
    for (const e of this.list) {
      if (e.fired || b.time < e.next) continue;
      if (e.when && !e.when(b)) continue;
      e.run(b);
      if (e.repeat) e.next = b.time + e.repeat * (0.6 + Math.random() * 0.8);
      else e.fired = true;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------
/** Shells landing in an area over a few seconds, keeping clear of the player. */
export function barrage(b: Battle, center: { x: number; z: number }, radius: number, shells: number, kg: number, from: Vector3 | null, seconds = 20): void {
  for (let i = 0; i < shells; i++) {
    b.later((i / Math.max(1, shells - 1)) * seconds * (0.7 + Math.random() * 0.3), () => {
      if (b.mission.result) return;
      const pp = b.playerPosition();
      for (let tries = 0; tries < 6; tries++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
        const x = center.x + Math.cos(a) * r, z = center.z + Math.sin(a) * r;
        if (pp && Math.hypot(pp.x - x, pp.z - z) < 45) continue;
        if (from) {
          b.effects.muzzleFlash(from, new Vector3(x - from.x, 0, z - from.z).normalize(), 12);
          audio.shot('tankGun', from);
        }
        const p = new Vector3(x, b.world.col.heightAt(x, z) + 0.5, z);
        b.later(from ? 1.6 : 0, () => b.explode(p, kg, null));
        break;
      }
    });
  }
}

/** Distant gunfire: a rumble and a flash beyond the battlefield. */
export function distantGuns(b: Battle, bearingDeg: number, distance: number): void {
  const pp = b.playerPosition() ?? new Vector3();
  const a = ((bearingDeg + (Math.random() - 0.5) * 40) * Math.PI) / 180;
  const p = new Vector3(pp.x + Math.sin(a) * distance, 0, pp.z - Math.cos(a) * distance);
  p.y = b.world.heightAt(p.x, p.z) + 2;
  const salvo = 2 + Math.floor(Math.random() * 4);
  for (let i = 0; i < salvo; i++) {
    b.later(i * (0.3 + Math.random() * 0.7), () => {
      audio.explosion(p, 30);
      b.effects.flakBurst(p.clone().setY(p.y + 4));
    });
  }
}

/** A building smoulders: a smoke column for the rest of the mission. */
export function smoke(b: Battle, x: number, z: number, scale = 1.5, seconds = 3600): void {
  const p = new Vector3(x, b.world.heightAt(x, z) + 4, z);
  b.effects.burn(() => p, seconds, 'smoke', scale);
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
        id: 'opening-salvo', at: 4,
        run: (bb) => {
          bb.say('Radio', side(bb, '04:45. The battleship in the canal has opened fire on the depot!', '04:45. Schleswig-Holstein opens fire. Assault groups, stand by.'));
          barrage(bb, { x: W.gate.x - 40, z: W.wallZ - 30 }, 60, 7, 18, ship, 25);
        },
      },
      {
        id: 'assault-1', at: 70,
        run: (bb) => bb.say(side(bb, 'Guardhouse No. 1', 'Assault group'), side(bb, 'Germans massing south of the wall, at the railway gate!', 'Forward to the railway gate. Cut the wire.')),
      },
      {
        id: 'gate-falls', when: (bb) => bb.zoneOwner('gate') === Faction.Germany,
        run: (bb) => bb.say('Radio', side(bb, 'They are through the railway gate! Fall back on Guardhouse No. 1.', 'Railway gate taken. Next objective: Guardhouse No. 1.')),
      },
      {
        // The heavy dive-bomber raid on the depot took place on 2 September; this mission compresses time.
        id: 'stuka-raid', at: 260,
        run: (bb) => {
          bb.say('Radio', side(bb, 'Aircraft from the south! Dive bombers! Take cover!', 'Stukas inbound on the barracks. Keep your heads down.'));
          bb.airRaid(Faction.Germany, 'ju87b1', 3, new Vector3(W.barracks.x, 0, W.barracks.z), 380);
        },
      },
      {
        id: 'barracks-burning', at: 300,
        run: (bb) => smoke(bb, W.barracks.x - 8, W.barracks.z, 2.2),
      },
      {
        id: 'naval-fire', at: 420, repeat: 240,
        run: (bb) => {
          const z = bb.mission.activeCapture?.zone?.def;
          if (!z) return;
          bb.say('Radio', side(bb, `Heavy shells on ${z.name}!`, `Naval gunfire on ${z.name}. Assault after the barrage.`));
          barrage(bb, z, z.radius + 30, 5, 18, ship, 18);
        },
      },
      { id: 'distant-guns', at: 30, repeat: 35, run: (bb) => distantGuns(bb, 200 + Math.random() * 60, 2500 + Math.random() * 1500) },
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
        id: 'bridge-barrage', at: 170, repeat: 260,
        run: (bb) => {
          bb.say('Radio', side(bb, 'German artillery ranging on the bridge!', 'Artillery fire on the bridge approaches.'));
          barrage(bb, { x: B.bridge.x, z: B.bridge.z - 60 }, 70, 6, 12, null, 22);
        },
      },
      {
        id: 'convoy-report', at: 40,
        run: (bb) => bb.say(side(bb, 'Reconnaissance', 'Radio'), side(bb, 'Enemy lorries on the east road, heading for the village.', 'Reinforcements are coming up the east road.')),
      },
      { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, Math.random() * 360, 3000 + Math.random() * 2000) },
    ];
  }
  // Air theatre
  return [
    { id: 'distant-guns', at: 60, repeat: 60, run: (bb) => distantGuns(bb, 260 + Math.random() * 40, 8000) },
    {
      id: 'town-burning', when: (bb) => bb.bombRuns > 0,
      run: (bb) => {
        if (bb.bombTargetPos) smoke(bb, bb.bombTargetPos.x, bb.bombTargetPos.z, 4);
      },
    },
  ];
}
