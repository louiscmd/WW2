// Mława, 1-3 September 1939: the Battle Mode battle and its event script.
// The Polish 20th Infantry Division (Col. Wilhelm Liszka-Lawicz) in the fortified Mława position against the
// Panzer Division Kempf and the 11th and 61st Infantry Divisions attacking from East Prussia. Layout in
// src/sim/terrains/mlawa.ts, map in src/world/maps/mlawa.ts.
import { Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { MLAWA, mlawaRoadX } from '../../sim/terrains/mlawa';
import { mlawaRoadblock, openMlawaRoadblock } from '../../world/maps/mlawa';
import type { Battle } from '../battle';
import { barrage, distantGuns, raid, ScriptedEvent, smoke } from '../events';
import { rand } from '../fireplan';
import { DAWN, ScenarioDef } from '../scenarios';

const PL = Faction.Poland;
const DE = Faction.Germany;

const side = (b: Battle, pl: string, de: string): string => (b.playerFaction === PL ? pl : de);

/**
 * Mława, 1-3 September 1939. A Battle Mode battle of its own (no story mission): either side, against AI or
 * online. Three objectives in attack order: the outpost village, the Uniszki bunker line behind the rails and
 * the anti-tank ditch, the command shelters on the rear hill. The German tanks can not cross the ditch or the
 * rails; the road through the line is closed by a roadblock the German pioneers blow (mlawaEvents).
 */
export function mlawaBattle(): ScenarioDef {
  const M = MLAWA;
  const de = M.germanBase, pl = M.polishBase, S = M.spawns, Z = M.zones;
  return {
    id: 'battle-mlawa', title: 'Mława', subtitle: 'The Uniszki bunkers', date: '1-3 September 1939',
    mode: 'infantry', map: 'mlawa',
    attacker: DE, playable: [PL, DE],
    timeLimitS: 1200,
    tickets: { [PL]: 220, [DE]: 240 },
    // the ckm nests take their crews from the garrison; the Germans attack with a stronger force
    infantry: { [PL]: 22, [DE]: 24 },
    // a misty morning over the meadows (the mist burns off as the battle goes on), then a clear day
    atmosphere: { ...DAWN, sunElevation: 12, fogDensity: 0.0016, weather: ['mist'] },
    zones: [
      { id: 'outposts', name: 'Uniszki Zawadzkie outposts', x: Z.outposts.x, z: Z.outposts.z, radius: 45, captureTime: 40 },
      { id: 'uniszki', name: 'Uniszki bunker line', x: Z.uniszki.x, z: Z.uniszki.z, radius: 50, captureTime: 80 },
      { id: 'redoubt', name: 'Command shelters (redoubt)', x: Z.redoubt.x, z: Z.redoubt.z, radius: 42, captureTime: 100 },
    ],
    spawns: [
      { id: 'de_base', name: 'Assembly area (Panzer Division Kempf)', kind: 'base', faction: DE, x: de.x, z: de.z, crate: true },
      { id: 'de_fob', name: 'Uniszki Zawadzkie (captured)', kind: 'fob', faction: DE, zone: 'outposts', x: S.de_fob.x, z: S.de_fob.z, crate: false },
      { id: 'de_fob2', name: 'Below the Uniszki hill (captured)', kind: 'fob', faction: DE, zone: 'uniszki', x: S.de_fob2.x, z: S.de_fob2.z, crate: false },
      { id: 'pl_base', name: 'Division reserve (Mława)', kind: 'base', faction: PL, x: pl.x, z: pl.z, crate: true },
      { id: 'pl_outposts', name: 'Outpost line south of the village', kind: 'position', faction: PL, zone: 'outposts', x: S.pl_outposts.x, z: S.pl_outposts.z, crate: false, classes: [0, 1, 2, 4, 5] },
      { id: 'pl_line', name: 'Uniszki hill trenches', kind: 'position', faction: PL, zone: 'uniszki', x: S.pl_line.x, z: S.pl_line.z, crate: true, classes: [0, 1, 2, 4, 5, 6] },
      { id: 'pl_redoubt', name: 'Redoubt (command shelters)', kind: 'position', faction: PL, zone: 'redoubt', x: S.pl_redoubt.x, z: S.pl_redoubt.z, crate: true },
    ],
    // Panzer Division Kempf: mostly Panzer I and II, a few Panzer III; the division had a TKS reconnaissance company
    extraTanks: { [DE]: ['pz1b', 'pz1b', 'pz2c', 'pz2c', 'pz3e'], [PL]: ['tks'] },
    // Parked transport: the division's lorry, field car and motorcycle at the edge of Mława; the German lorries,
    // staff car and sidecar combination at the assembly area.
    motorPool: [
      { faction: PL, id: 'pf621', x: mlawaRoadX(pl.z) + 16, z: pl.z + 10, yaw: Math.PI },
      { faction: PL, id: 'pf508', x: mlawaRoadX(pl.z) + 16, z: pl.z + 20, yaw: Math.PI },
      { faction: PL, id: 'sokol1000', x: mlawaRoadX(pl.z) - 14, z: pl.z - 6, yaw: Math.PI },
      { faction: DE, id: 'opelblitz', x: mlawaRoadX(de.z) + 18, z: de.z - 14, yaw: 0 },
      { faction: DE, id: 'opelblitz', x: mlawaRoadX(de.z) + 18, z: de.z - 24, yaw: 0 },
      { faction: DE, id: 'horch901', x: mlawaRoadX(de.z) - 16, z: de.z - 8, yaw: 0 },
      { faction: DE, id: 'bmwr12', x: mlawaRoadX(de.z) - 16, z: de.z - 18, yaw: 0 },
    ],
    briefing: {
      [PL]: 'The 20th Infantry Division of Col. Wilhelm Liszka-Lawicz holds the Mława position. Hold the outposts in Uniszki Zawadzkie, then the bunkers ' +
        'on the Uniszki hill behind the rails and the anti-tank ditch, then the command shelters on the rear hill. The panzers can not cross the ditch: ' +
        'stop their infantry at the wire and keep the roadblock on the road shut. Anti-tank rifles to the roadblock if they blow it.',
      [DE]: 'Panzer Division Kempf and the 11th Infantry Division attack from East Prussia. Take the outpost village of Uniszki Zawadzkie, then the bunker line ' +
        'on the Uniszki hill and the command shelters behind it. Rails and an anti-tank ditch stop the tanks: the infantry goes through the gaps on foot. ' +
        'Pioneers: blow the roadblock on the road (stay at it) and the tanks can follow.',
    },
    historical:
      'From 1 to 3 September 1939 the Polish 20th Infantry Division under Col. Wilhelm Liszka-Lawicz held the fortified Mława position, concrete bunkers on ' +
      'the Uniszki and Rzęgnowo hills behind an anti-tank ditch and rows of rails, against the Panzer Division Kempf and the 11th and 61st Infantry Divisions of the ' +
      'German 3rd Army. The tank attacks at Uniszki on 1 and 2 September broke down in front of the obstacles with heavy losses. The division withdrew on the night ' +
      'of 3 September, when the Germans turned the position from the east. The layout is simplified.',
  };
}

/**
 * Mława, 1-3 September 1939. German artillery on the objective under attack; the division's 75 mm guns on the
 * meadows and the approach; Ju 87s on the bunkers; the German pioneers at the roadblock on the road (a German
 * soldier who stays at it for a while lays the charges, and the pioneers blow it anyway some time after the
 * outposts fall): once it is open the tanks can drive through the line; the border battle all round.
 */
export function mlawaEvents(): ScriptedEvent[] {
  const M = MLAWA;
  const zoneName = (id: string | undefined): string =>
    id === 'outposts' ? 'Uniszki Zawadzkie' : id === 'redoubt' ? 'the command shelters' : 'the Uniszki bunkers';
  // the ground the attack must cross to reach the objective now contested (north of it)
  const approach = (bb: Battle): { x: number; z: number } => {
    const z = bb.mission.activeCapture?.zone?.def;
    return z ? { x: z.x + rand(bb.rng, -60, 60), z: z.z - rand(bb.rng, 90, 150) } : { x: 0, z: -330 };
  };
  // the pioneers at the roadblock: seconds a German has spent at it, when the outposts fell, charges set
  const pio = { atBlock: 0, last: -1, fallenAt: -1, set: false };
  const blow = (bb: Battle, by: 'man' | 'order'): void => {
    pio.set = true;
    bb.say('Radio', side(bb,
      by === 'man' ? 'German pioneers at the roadblock on the road! They are laying charges!' : 'Explosions at the roadblock on the road! German pioneers!',
      'Pioneers: charges laid on the roadblock. Clear the road, twenty seconds!'));
    bb.later(rand(bb.rng, 18, 22), () => {
      if (bb.mission.result || !openMlawaRoadblock(bb.world)) return;
      for (const p of mlawaRoadblock.points) {
        const pos = new Vector3(p.x + rand(bb.rng, -3, 3), bb.world.heightAt(p.x, p.z) + 0.8, p.z);
        bb.explode(pos, 4, null, { walls: true });
      }
      bb.say('Radio', side(bb, 'They have blown the roadblock! Tanks can come down the road through the line!', 'The roadblock is down. Panzers, forward through the line on the road!'));
    });
  };
  const losses = new Set<object>();
  return [
    {
      id: 'opening', at: 4, jitter: 3,
      run: (bb) => bb.say('Radio', side(bb,
        'Germans coming down the Nidzica road from East Prussia. Outposts, hold the village; the line holds the hills. Nobody falls back.',
        'Panzer Division Kempf, attack. Through Uniszki Zawadzkie to the bunkers on the hill. Rails and a ditch in front of them: infantry first.')),
    },
    {
      id: 'recon', at: 40, jitter: 15,
      run: (bb) => bb.say(side(bb, 'Observation post', 'Reconnaissance'), side(bb,
        'Tanks and lorries on the road north of the meadows, infantry spreading out along the brook.',
        'Concrete bunkers on the hill south of the village. Rows of rails, a tank ditch, wire. The road is blocked.')),
    },
    { id: 'outpost-smoke', at: 1, run: (bb) => { smoke(bb, M.outpost.x - 70, M.outpost.z - 6, 1.8); smoke(bb, mlawaRoadX(-212) - 22, -212, 1.4); } },
    {
      id: 'de-art', at: 80, repeat: 170, jitter: 60,
      run: (bb) => {
        const z = bb.mission.activeCapture?.zone?.def;
        const name = zoneName(z?.id);
        bb.say('Radio', side(bb, `German artillery on ${name}! Into the shelters!`, `Our artillery is firing on ${name}.`));
        const t = z ? { x: z.x + 20, z: z.z + 10 } : { x: M.bunkers[2].x, z: M.bunkers[2].z };
        barrage(bb, t, 90, 6, 12, null, 22, { firing: DE });
      },
    },
    {
      id: 'pl-art', at: 140, repeat: 190, jitter: 70,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Our seventy-fives are firing on the meadows!', 'Polish guns are shelling our approach!'));
        barrage(bb, approach(bb), 80, 5, 8, null, 18, { firing: PL });
      },
    },
    {
      id: 'stuka-raid', at: 420, jitter: 120,
      run: (bb) => {
        const z = bb.mission.activeCapture?.zone?.def;
        const t = z && z.id !== 'outposts' ? z : { x: M.bunkers[1].x, z: M.bunkers[1].z };
        const name = z && z.id !== 'outposts' ? zoneName(z.id) : 'the Uniszki bunkers';
        bb.say('Radio', side(bb, `Stukas over ${name}! Take cover!`, `Stukas are on the way to ${name}.`));
        raid(bb, DE, 'ju87b1', 3, new Vector3(t.x, 0, t.z), 380, 0, 60, { warn: false });
      },
    },
    {
      // the pioneers and the roadblock: a German who stays at it lays the charges; the engineers blow it
      // anyway a few minutes after the outposts fall
      id: 'roadblock', at: 10, repeat: 2, jitter: 0,
      run: (bb) => {
        if (pio.set || mlawaRoadblock.open) return;
        const dt = pio.last < 0 ? 0 : bb.time - pio.last;
        pio.last = bb.time;
        const near = bb.soldiers.some((s) => s.alive && !s.inVehicle && s.faction === DE
          && mlawaRoadblock.points.some((p) => Math.hypot(s.center.x - p.x, s.center.z - p.z) < 9));
        pio.atBlock = near ? pio.atBlock + dt : Math.max(0, pio.atBlock - dt * 0.5);
        if (pio.fallenAt < 0 && bb.zoneOwner('outposts') === DE) pio.fallenAt = bb.time;
        if (pio.atBlock >= 15) blow(bb, 'man');
        else if (pio.fallenAt >= 0 && bb.time - pio.fallenAt > 180) blow(bb, 'order');
      },
    },
    {
      // the first panzer knocked out in front of the obstacles (it happened over and over on 1-2 September)
      id: 'panzer-stopped', at: 30, repeat: 5, jitter: 0,
      run: (bb) => {
        for (const t of bb.tanks) {
          if (t.alive || t.faction !== DE || losses.has(t)) continue;
          losses.add(t);
          const dz = t.pos.z - M.ditchZ(t.pos.x);
          if (losses.size === 1 && dz > -80 && dz < 10) {
            bb.say('Radio', side(bb, 'A panzer burning in front of the rails! They can not get over the ditch!', 'A tank lost at the obstacles. Keep the tanks back and give fire support!'));
          }
        }
      },
    },
    {
      id: 'outposts-lost', when: (bb) => bb.zoneOwner('outposts') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'The outposts are lost. Back to the bunkers, through the gaps in the rails!', 'Uniszki Zawadzkie taken. On to the bunker line: through the rails on foot.')),
    },
    {
      id: 'line-lost', when: (bb) => bb.zoneOwner('uniszki') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'The Uniszki bunkers have fallen. Hold the command shelters!', 'The bunker line is ours. Now the command shelters on the hill behind.')),
    },
    {
      id: 'liszka', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'redoubt',
      run: (bb) => bb.say(side(bb, 'Col. Liszka-Lawicz', 'Radio'), side(bb,
        'Division to all units: Uniszki is lost but Mława still holds. Counter-attack from the shelters, throw them back off the hill.',
        'The Polish divisional command is in the shelters on the hill behind the line. Take it.')),
    },
    // the fighting east of the position (the Mazowiecka Cavalry Brigade, Rzęgnowo and Grudusk) and the border battle west
    { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, bb.rng.next() < 0.65 ? rand(bb.rng, 60, 120) : rand(bb.rng, 280, 330), rand(bb.rng, 3000, 5000)) },
  ];
}
