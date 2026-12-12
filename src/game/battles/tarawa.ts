// Tarawa (Betio), 20-23 November 1943: the Battle Mode battle and its event script.
// The 2nd Marine Division (2nd and 8th Marines) against the 3rd Special Base Force and the Sasebo 7th Special Naval
// Landing Force under Rear Admiral Keiji Shibasaki, on Red Beaches 1-3. Layout in src/sim/terrains/tarawa.ts, map in
// src/world/maps/tarawa.ts. The US team is the Allied team (Faction.Poland in the engine), Japan the Axis team
// (Faction.Germany); scenario.nations maps them to 'US' and 'JP'.
import { Vector3 } from 'three';
import { audio } from '../../core/audio';
import { Faction, findMunition, MUNITIONS, type Munition } from '../../sim/ballistics';
import { reefZ, RUNWAY, seawallZ, TARAWA } from '../../sim/terrains/tarawa';
import { tarawaFires, tarawaNests, tarawaWrecks } from '../../world/maps/tarawa';
import type { LandingCraft } from '../../entities/boat';
import type { Battle } from '../battle';
import { barrage, distantGuns, ScriptedEvent, smoke } from '../events';
import { rand } from '../fireplan';
import type { ScenarioDef } from '../scenarios';

const US = Faction.Poland;
const JP = Faction.Germany;

const side = (b: Battle, us: string, jp: string): string => (b.playerFaction === US ? us : jp);

/**
 * Tarawa, 20 November 1943. A Battle Mode battle (US Marines against Japan, either side, against AI or online); the
 * Japanese defence is the default side. Three objectives in attack order: the sea wall at Red Beach 2 by the pier
 * (D-Day), the airstrip (D+1: the 1st Battalion, 2nd Marines crossed it to the ocean shore and cut the island in
 * two), Shibasaki's command bunker behind Red Beach 3 (D+2). The Marines come in by landing craft from the transports:
 * the boats ground on the edge of the reef and the men wade the reef flat under fire; a player may also start in the
 * water at the reef edge. The Japanese hold the sea wall's log pillboxes, the trenches, the bombproofs and the bunker.
 */
export function tarawaBattle(): ScenarioDef {
  const S = TARAWA.spawns, Z = TARAWA.zones;
  const lane = (id: string, name: string, x: number, spread: number) => ({ id, name, x, z: reefZ(x) - 3, fromZ: reefZ(x) - 210, spread });
  return {
    id: 'battle-tarawa', title: 'Tarawa', subtitle: 'Red Beaches 1-3, Betio', date: '20-23 November 1943',
    mode: 'infantry', map: 'tarawa',
    attacker: US, playable: [JP, US],
    nations: { [US]: 'US', [JP]: 'JP' },
    timeLimitS: 1800,
    // the waves of the 2nd and 8th Marines (and the men still in the transports, the US tickets) against a garrison
    // that fought almost to the last man (of some 4,800 defenders 17 Japanese and 129 Korean labourers were taken)
    tickets: { [US]: 560, [JP]: 600 },
    infantry: { [US]: 150, [JP]: 85 },
    craters: true,
    // the defenders had ranged the reef for months: every gun had its lane across it
    registeredFire: 0.55,
    reinforceS: { [JP]: 1.8 },
    // 09:00 on the equator in November: a high sun from the east-south-east, a tropical haze thickened by the smoke of
    // the bombardment and the burning island
    atmosphere: {
      sunAzimuth: 112, sunElevation: 44, sunColor: 0xfff1da, sunIntensity: 2.7, fogColor: 0xb5c0bd, fogDensity: 0.00085,
      turbidity: 7, rayleigh: 1.5, exposure: 0.37, shadowRange: 95, weather: ['clear'],
    },
    zones: [
      { id: 'seawall', name: 'Red Beach 2 sea wall', x: Z.seawall.x, z: Z.seawall.z, radius: 38, captureTime: 140 },
      { id: 'airfield', name: 'The airstrip', x: Z.airfield.x, z: Z.airfield.z, radius: 46, captureTime: 130 },
      { id: 'bunker', name: 'Shibasaki\'s command bunker', x: Z.bunker.x, z: Z.bunker.z, radius: 34, captureTime: 160 },
    ],
    landing: {
      faction: US, aiShare: 1, cap: 28,
      // the transports of Task Force 53 off Betio and the fire support ships: Maryland (Admiral Hill's flagship) and
      // Colorado offshore, the destroyers Ringgold and Dashiell inside the lagoon, firing on the beaches at close range
      fleet: {
        transports: [
          { name: 'USS Zeilin (APA-3)', x: -620, z: -1280, yaw: Math.PI + 0.08 },
          { name: 'USS Heywood (APA-6)', x: -300, z: -1340, yaw: Math.PI - 0.05 },
          { name: 'USS Arthur Middleton (APA-25)', x: 20, z: -1300, yaw: Math.PI + 0.04 },
          { name: 'USS William P. Biddle (APA-8)', x: 330, z: -1370, yaw: Math.PI - 0.06 },
          { name: 'USS Sheridan (APA-51)', x: -150, z: -1560, yaw: Math.PI + 0.1 },
        ],
        warships: [
          { kind: 'battleship', name: 'USS Maryland (BB-46)', x: -900, z: -1650, yaw: Math.PI / 2 + 0.25, target: 'bluffs' },
          { kind: 'battleship', name: 'USS Colorado (BB-45)', x: 560, z: -1720, yaw: Math.PI / 2 - 0.1, target: 'bluffs' },
          { kind: 'destroyer', name: 'USS Ringgold (DD-500)', x: -420, z: -900, yaw: Math.PI / 2, target: 'draw' },
          { kind: 'destroyer', name: 'USS Dashiell (DD-659)', x: 260, z: -930, yaw: -Math.PI / 2, target: 'draw' },
        ],
        firstWave: { boats: 14, men: 10, xFrom: -540, xTo: 330, startOut: 150 },
        landFrom: -540, landTo: 340,
        boatLoad: 20, afloatShare: 0.35, launchGap: 3.8,
      },
      lanes: [
        lane('red2', 'Red Beach 2', -170, 26),
        lane('red1', 'Red Beach 1', -470, 22),
        lane('red3', 'Red Beach 3', 170, 26),
      ],
    },
    spawns: [
      { id: 'us_boat_r2', name: 'Boat wave, Red Beach 2', kind: 'boat', lane: 'red2', faction: US, x: -170, z: reefZ(-170) - 2, crate: false },
      { id: 'us_boat_r1', name: 'Boat wave, Red Beach 1', kind: 'boat', lane: 'red1', faction: US, x: -470, z: reefZ(-470) - 2, crate: false },
      { id: 'us_boat_r3', name: 'Boat wave, Red Beach 3', kind: 'boat', lane: 'red3', faction: US, x: 170, z: reefZ(170) - 2, crate: false },
      { id: 'us_reef_r2', name: 'Reef edge, Red 2 (2nd Battalion, 2nd Marines)', kind: 'base', faction: US, x: TARAWA.usRed2.x, z: TARAWA.usRed2.z, crate: true },
      { id: 'us_reef_r3', name: 'Reef edge, Red 3 (2nd Battalion, 8th Marines)', kind: 'base', faction: US, x: TARAWA.usRed3.x, z: TARAWA.usRed3.z, crate: false },
      { id: 'us_reef_r1', name: 'Reef edge, Red 1 (3rd Battalion, 2nd Marines)', kind: 'base', faction: US, x: TARAWA.usRed1.x, z: TARAWA.usRed1.z, crate: false },
      { id: 'us_seawall', name: 'Under the sea wall (Red 2)', kind: 'fob', faction: US, zone: 'seawall', x: S.us_seawall.x, z: S.us_seawall.z, crate: true },
      { id: 'us_airfield', name: 'North edge of the airstrip', kind: 'fob', faction: US, zone: 'airfield', x: S.us_airfield.x, z: S.us_airfield.z, crate: false },
      // the forward positions first: a Japanese player starts at the sea wall (the default pick), not 450 m back
      { id: 'jp_seawall', name: 'Behind the sea wall (Red 2)', kind: 'position', faction: JP, zone: 'seawall', x: S.jp_seawall.x, z: S.jp_seawall.z, crate: false, classes: [0, 1, 2, 4, 5] },
      { id: 'jp_pocket', name: 'The Pocket (Red 1 and Red 2)', kind: 'position', faction: JP, x: S.jp_pocket.x, z: S.jp_pocket.z, crate: true, classes: [0, 1, 2, 3] },
      { id: 'jp_base', name: 'Barracks by the ocean shore (Sasebo 7th SNLF)', kind: 'base', faction: JP, x: TARAWA.japanBase.x, z: TARAWA.japanBase.z, crate: true },
      { id: 'jp_airfield', name: 'Revetments by the airstrip', kind: 'position', faction: JP, zone: 'airfield', x: S.jp_airfield.x, z: S.jp_airfield.z, crate: true },
      { id: 'jp_bunker', name: 'Command bunker', kind: 'position', faction: JP, zone: 'bunker', x: S.jp_bunker.x, z: S.jp_bunker.z, crate: true },
      { id: 'jp_east', name: 'Bombproof by the Burns-Philp wharf', kind: 'position', faction: JP, x: S.jp_east.x, z: S.jp_east.z, crate: true },
    ],
    extraTanks: {}, motorPool: [], convoys: [],
    // the Marines' Shermans were M4A2s (C Company, I MAC Tank Battalion); the defenders' Type 95s were dug in
    deployTanks: { [US]: ['m4a2'], [JP]: [] },
    briefing: {
      [JP]: 'Rear Admiral Shibasaki has said a million men could not take Betio in a hundred years. The Americans are coming over the reef on a low tide: ' +
        'their boats ground at its edge and the men must wade hundreds of metres to the sea wall. Every machine gun in the wall has its lane across the reef. ' +
        'Hold the sea wall at Red Beach 2, then the airstrip, then the command bunker. Knee mortars on the reef, the 75 mm guns on the amtracs. ' +
        'There is no retreat and no relief: fight from the pillboxes, the trenches and the bombproofs.',
      [US]: 'D-Day, 20 November. The tide has not come: the boats ground at the edge of the reef. Pick a boat wave (the ramp drops when she grounds; F at the ramp drops it ' +
        'at once) or start in the water at the reef edge, then wade in: keep moving, use the pier, the hulk and the knocked-out amtracs for cover. ' +
        'Get under the sea wall at Red Beach 2 and over it through the breaches, then across the airstrip to cut the island in two, then Shibasaki\'s ' +
        'command bunker behind Red Beach 3: work in on it from the flanks, the blast walls cover its doors. Shermans may be deployed at the reef edge.',
    },
    historical:
      'On 20 November 1943 the 2nd Marine Division landed on Betio. A neap tide left too little water over the reef: the amtracs crossed it, but the ' +
      'boats behind them grounded at its edge and the Marines waded 500 to 700 metres under fire, many of them killed in the water. By nightfall some ' +
      '5,000 men held a strip of beach under the sea wall. On D+1 the 1st Battalion, 2nd Marines crossed the airstrip to the ocean shore; Shibasaki ' +
      'was killed on the first afternoon. The island was declared secure on 23 November after a last night of counter-attacks. About 1,000 Marines ' +
      'and sailors were killed and 2,100 wounded in 76 hours; of some 4,700 defenders 17 Japanese and 129 Korean labourers survived. The ground is ' +
      'compressed: the beaches are shorter and the reef narrower than they were.',
  };
}

/** The Type 92's 7.7 mm round when the Japanese weapons exist, a 7.92 mm round standing in until then. */
function jpRound(): Munition {
  return findMunition('77_arisaka');
}

/** A boat running in (or on the reef with its ramp still up) within `range` m of its landing point, at random. */
function pickBoat(bb: Battle, range: number, grounded: boolean): LandingCraft | null {
  const list = bb.boats.filter((bt) => bt.alive && (bt.run.phase === 'underway' || (grounded && (bt.run.phase === 'grounded' || bt.run.phase === 'opening')))
    && Math.hypot(bt.target.x - bt.pos.x, bt.target.z - bt.pos.z) < range);
  return list.length ? list[Math.floor(bb.rng.next() * list.length)] : null;
}

/**
 * A burst from the nearest machine gun in the sea wall at a boat's ramp: real rounds (they ring off the steel, the
 * men standing up above the gunwale are hit), aimed with the drop over the range and a gunner's dispersion.
 */
function mgBurst(bb: Battle, bt: LandingCraft): void {
  if (!tarawaNests.length) return;
  let nest = tarawaNests[0], best = Infinity;
  for (const n of tarawaNests) {
    const d = Math.abs(n.x - bt.pos.x);
    if (d < best) {
      best = d;
      nest = n;
    }
  }
  const from = new Vector3(nest.x + rand(bb.rng, -12, 12), 0, nest.z + 1);
  from.y = bb.world.col.heightAt(from.x, from.z) + 0.7;
  const m = jpRound();
  const v = 730;
  const n = 4 + Math.floor(bb.rng.next() * 6);
  for (let i = 0; i < n; i++) {
    // the Type 92 fires slowly (about 450 rounds a minute, fed from 30-round strips): the "woodpecker"
    bb.later(i * 0.13, () => {
      audio.shot('mg', from, { key: true });
      if (!bt.alive) return;
      const aim = bt.toWorld(new Vector3(rand(bb.rng, -1.4, 1.4), rand(bb.rng, 0.8, 2.9), -5.3 - rand(bb.rng, 0, 3)));
      const d = aim.distanceTo(from);
      const tof = d / v;
      aim.addScaledVector(bt.forward(), Math.max(0, bt.speed) * tof);
      aim.y += 0.5 * 9.81 * tof * tof;
      const disp = d * 0.004;
      aim.x += rand(bb.rng, -disp, disp);
      aim.y += rand(bb.rng, -disp, disp) * 0.6;
      const dir = aim.sub(from).normalize();
      bb.fire({ origin: from.clone(), velocity: dir.multiplyScalar(v), munition: m, source: null, tracer: i % 3 === 0 });
    });
  }
}

/** Burst charge of the knee mortar's 50 mm Type 89 HE shell (src/sim/ballistics.ts). */
const KNEE_MORTAR_KG = MUNITIONS.find((m) => m.id === '50_type89_he')?.explosiveKg ?? 0.15;

/** When each knee-mortar pit fires next (b.time), by post. */
const mortarNext = new Map<object, number>();

/**
 * The knee mortars (Type 89 grenade dischargers) behind the wall: a pit with a man at it fires every 6-11 s at a
 * Marine on the reef or the beach, the round bursting within 2-12 m of him. Never where Japanese are close.
 */
function mortarCrews(bb: Battle): void {
  const us = bb.soldiers.filter((s) => s.alive && s.faction === US && !s.boat && !s.inVehicle && s.pos.z < seawallZ(s.pos.x) + 6);
  if (!us.length) return;
  for (const p of bb.posts) {
    if (p.kind !== 'mortar') continue;
    if ((mortarNext.get(p) ?? 0) > bb.time) continue;
    if (!p.men.some((m) => m.alive && Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < 9)) continue;
    mortarNext.set(p, bb.time + rand(bb.rng, 6, 11));
    // the discharger reaches about 650 m: the nearest Marines within it
    const near = us.filter((s) => Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 450);
    if (!near.length) continue;
    const t = near[Math.floor(bb.rng.next() * near.length)];
    const a = rand(bb.rng, 0, Math.PI * 2), r = rand(bb.rng, 2, 12);
    const x = t.pos.x + Math.cos(a) * r, z = t.pos.z + Math.sin(a) * r;
    const from = new Vector3(p.x, bb.world.col.heightAt(p.x, p.z) + 0.8, p.z);
    audio.shot('cannon', from);
    bb.effects.muzzleFlash(from, new Vector3(0, 1, -0.5).normalize(), 0.8);
    bb.later(rand(bb.rng, 6, 10), () => {
      if (bb.mission.result) return;
      for (const s of bb.soldiers) if (s.alive && s.faction === JP && Math.hypot(s.pos.x - x, s.pos.z - z) < 15) return;
      // the 50 mm Type 89 HE shell (about 150 g of TNT)
      bb.explode(new Vector3(x, Math.max(bb.world.terrain.waterLevel, bb.world.col.heightAt(x, z)) + 0.1, z), KNEE_MORTAR_KG, null, {});
    });
  }
}

/** Where the Japanese guns fire: the reef or the beach short of the current objective. */
function reefTarget(bb: Battle): { x: number; z: number } {
  const zn = bb.mission.activeCapture?.zone?.def;
  const x = zn ? zn.x + rand(bb.rng, -120, 120) : rand(bb.rng, -500, 350);
  return { x, z: seawallZ(x) - rand(bb.rng, 8, 240) };
}

/** Lands an AI Sherman at the reef edge (C Company's M4A2s): it wades in to the beach in front of the fight. */
function landSherman(bb: Battle, x: number): void {
  const z = reefZ(x) + rand(bb.rng, 6, 14);
  const ox = x + rand(bb.rng, -20, 20);
  bb.landAITank(US, 'm4a2', x, z, Math.PI + rand(bb.rng, -0.15, 0.15), { x: ox, z: seawallZ(ox) - rand(bb.rng, 8, 16) }, 10);
}

const AI_TANKS_MAX = 2;

/**
 * Tarawa events: the 8-inch guns' duel with the fleet at dawn (Maryland silenced the battery at Temakin Point), the
 * guns of the fleet on the island, the Japanese guns and knee mortars on the reef, the machine guns raking the boats,
 * the burning amtracs, the pier, the radio of the three days.
 */
export function tarawaEvents(): ScriptedEvent[] {
  const T = TARAWA;
  const g8 = T.gun8[0];
  return [
    {
      id: 'opening', at: 3, jitter: 2,
      run: (bb) => bb.say('Radio', side(bb,
        'The boats are grounding on the reef! Over the side and wade in! Keep moving, spread out, head for the sea wall!',
        'Enemy boats stopped at the edge of the reef! All guns, fire on the reef!')),
    },
    {
      id: 'burning', at: 1,
      run: (bb) => {
        mortarNext.clear();
        for (const w of tarawaWrecks) bb.placeTankWreck(US, 'm4a2', w.x, w.z, w.yaw + Math.PI, w.turret);
        for (const f of tarawaFires) {
          smoke(bb, f.x, f.z, f.fire ? 1.3 : 0.8);
          if (f.fire) {
            const p = new Vector3(f.x, bb.world.col.heightAt(f.x, f.z) + 1.2, f.z);
            bb.effects.burn(() => p, 3600, 'fire', 0.8);
          }
        }
        // the smoke of the island burning after the bombardment
        smoke(bb, -200, 260, 2.6);
        smoke(bb, 300, 300, 2.2);
        smoke(bb, -560, 340, 2.0);
      },
    },
    {
      // the 8-inch battery at Temakin Point fires on the transports; Maryland answers and blows up its magazine
      id: 'gun8-fires', at: 12, jitter: 3,
      run: (bb) => {
        const from = new Vector3(g8.x, bb.world.col.heightAt(g8.x, g8.z) + 3, g8.z);
        for (let i = 0; i < 2; i++) {
          bb.later(i * 6, () => {
            audio.shot('tankGun', from);
            bb.effects.muzzleFlash(from, new Vector3(-0.6, 0.1, -0.8).normalize(), 22);
            const x = rand(bb.rng, -700, 300), z = rand(bb.rng, -1450, -1150);
            bb.later(4.5, () => bb.explode(new Vector3(x, bb.world.terrain.waterLevel, z), 8, null, {}));
          });
        }
        bb.say('Radio', side(bb, 'The big guns at the south-west point are firing on the transports!', 'The eight-inch guns are firing on the enemy transports!'));
      },
    },
    {
      id: 'maryland', at: 30, jitter: 4,
      run: (bb) => {
        const x = g8.x + rand(bb.rng, -6, 6), z = g8.z + rand(bb.rng, -6, 6);
        audio.navalGun(new Vector3(-900, 8, -1650), true);
        bb.later(3.5, () => {
          bb.explode(new Vector3(x, bb.world.col.heightAt(x, z) + 0.5, z), 40, null, { walls: true });
          bb.later(1.2, () => bb.explode(new Vector3(g8.x + 12, bb.world.col.heightAt(g8.x + 12, g8.z + 14) + 0.5, g8.z + 14), 60, null, { walls: true }));
          smoke(bb, g8.x, g8.z, 3);
          bb.say('Radio', side(bb, 'Maryland has hit the eight-inch battery. Their magazine has gone up!', 'The battery at the point has been hit. The magazine exploded!'));
        });
      },
    },
    // the Japanese guns and mortars on the reef and the beach
    {
      id: 'jp-guns', at: 35, repeat: 45, jitter: 15,
      run: (bb) => {
        if (bb.rng.next() < 0.3) bb.say('Radio', side(bb, 'Mortars and artillery on the reef! They have it ranged!', 'Our guns are firing on the reef.'));
        barrage(bb, reefTarget(bb), 70, 7, 6, null, 16, { firing: JP, dangerClose: true });
      },
    },
    { id: 'knee-mortars', at: 10, repeat: 1.2, jitter: 0.3, run: (bb) => mortarCrews(bb) },
    // the boats coming in: shells bursting among them (a direct hit sinks a boat), machine guns raking their ramps
    {
      id: 'boat-shells', at: 14, repeat: 5, jitter: 2.5,
      run: (bb) => {
        const bt = pickBoat(bb, 320, false);
        if (!bt) return;
        const mine = bb.playerBoat === bt;
        const direct = bb.rng.next() < (mine ? 0.02 : 0.06);
        const a = rand(bb.rng, 0, Math.PI * 2), r = direct ? rand(bb.rng, 0, 0.6) : rand(bb.rng, mine ? 12 : 7, 45);
        const lead = bt.forward().multiplyScalar(Math.max(0, bt.speed) * 1.5);
        const p = new Vector3(bt.pos.x + lead.x + Math.cos(a) * r, bb.world.terrain.waterLevel, bt.pos.z + lead.z + Math.sin(a) * r);
        if (direct) p.y = bt.pos.y + 1.2;
        bb.explode(p, 5, null);
      },
    },
    {
      id: 'boat-mg', at: 9, repeat: 1.0, jitter: 0.5,
      run: (bb) => {
        const bt = pickBoat(bb, 360, true);
        if (bt) mgBurst(bb, bt);
      },
    },
    // C Company's Shermans came in over the reef on D-Day; most were lost in shell holes and to the guns
    {
      id: 'tanks-1', at: 70,
      run: (bb) => {
        landSherman(bb, 140);
        landSherman(bb, 200);
        bb.say('Radio', side(bb, 'Shermans coming in over the reef at Red 3! Guide them round the shell holes!', 'Enemy tanks on the reef! The 37s are to stop them at the wall.'));
      },
    },
    {
      id: 'tanks-wave', at: 400, repeat: 360, jitter: 40,
      run: (bb) => {
        const alive = bb.tanks.filter((t) => t.alive && t.faction === US && t.tag === 'landing').length;
        for (let i = alive; i < AI_TANKS_MAX; i++) landSherman(bb, rand(bb.rng, -200, 250));
      },
    },
    {
      // the 37 mm and 75 mm guns behind the wall fire on a tank that has come ashore (about one shot in three hits)
      id: 'at-guns', at: 90, repeat: 20, jitter: 8,
      run: (bb) => {
        const tank = bb.tanks.find((t) => t.alive && t.faction === US && t !== bb.playerTank && t.pos.z > seawallZ(t.pos.x) - 120 && bb.zoneOwner('seawall') !== US);
        if (!tank || bb.rng.next() > 0.5) return;
        const fx = tank.pos.x + rand(bb.rng, -60, 60), fz = seawallZ(fx) + rand(bb.rng, 15, 40);
        const from = new Vector3(fx, bb.world.col.heightAt(fx, fz) + 1.0, fz);
        audio.shot('tankGun', from);
        bb.effects.muzzleFlash(from, new Vector3(tank.pos.x - fx, 0, tank.pos.z - fz).normalize(), 6);
        bb.later(Math.hypot(tank.pos.x - fx, tank.pos.z - fz) / 700, () => {
          if (!tank.alive) return;
          bb.explode(tank.pos.clone().setY(tank.pos.y + 1.2), 0.6, null, {});
          if (bb.rng.next() < 0.2) tank.destroy(null, bb);
        });
      },
    },
    {
      // the scout-snipers of Lt. Hawkins clear the pier with flamethrowers (the pier caught fire)
      id: 'pier', at: 75, jitter: 10,
      run: (bb) => {
        const x = T.pierX, z = seawallZ(x) - 160;
        bb.say('Radio', side(bb, 'Hawkins\'s scout-snipers are clearing the pier. The end of it is burning!', 'The enemy has taken the end of the long pier. It is burning.'));
        const p = new Vector3(x, 2.2, z);
        bb.effects.burn(() => p, 600, 'fire', 1);
        smoke(bb, x, z, 1.6, 600);
      },
    },
    {
      id: 'issue-in-doubt', at: 240, jitter: 40,
      run: (bb) => bb.say(side(bb, 'Division', 'Radio'), side(bb,
        'Division to Corps: issue in doubt. Committing the reserve. Land them on the reef at Red 2.',
        'The Americans are clinging to the beach under the sea wall. Drive them back into the sea!')),
    },
    {
      id: 'mg-ambience', at: 5, repeat: 3, jitter: 2,
      // the fight on the other beaches: Red 1 in the cove to the west, the east end beyond the wharf
      run: (bb) => { if (bb.rng.next() < 0.5) distantGuns(bb, bb.rng.next() < 0.5 ? rand(bb.rng, 250, 290) : rand(bb.rng, 70, 110), rand(bb.rng, 900, 1800)); },
    },
    { id: 'ships', at: 15, repeat: 20, run: (bb) => distantGuns(bb, rand(bb.rng, 320, 20), rand(bb.rng, 2500, 5000)) },
    {
      // the carrier aircraft strafing and bombing the island ahead of the Marines
      id: 'air-strike', at: 150, repeat: 260, jitter: 60,
      run: (bb) => {
        const zn = bb.mission.activeCapture?.zone?.def;
        if (!zn) return;
        bb.say('Radio', side(bb, 'Hellcats and Dauntlesses coming in on the island!', 'Enemy aircraft! Take cover!'));
        barrage(bb, { x: zn.x + rand(bb.rng, -40, 40), z: zn.z + rand(bb.rng, 60, 140) }, 50, 4, 110, null, 6, { firing: US });
      },
    },
    {
      id: 'seawall-taken', when: (bb) => bb.zoneOwner('seawall') === US,
      run: (bb) => bb.say('Radio', side(bb, 'We are over the wall at Red 2! Clear the pillboxes behind it, then on to the airstrip!', 'The Americans are over the sea wall! Hold the airstrip!')),
    },
    {
      id: 'airfield-push', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'airfield',
      run: (bb) => bb.later(10, () => bb.say(side(bb, 'Col. Shoup', 'Radio'), side(bb,
        'Casualties many. Percentage dead not known. Combat efficiency: we are winning. Across the airstrip to the ocean shore!',
        'The enemy is crossing the airstrip. Fire from the revetments!'))),
    },
    {
      id: 'airfield-taken', when: (bb) => bb.zoneOwner('airfield') === US,
      run: (bb) => bb.say('Radio', side(bb, 'We hold the airstrip: the island is cut in two. Turn east, on the command bunker!', 'The airstrip has fallen. Everyone to the command post!')),
    },
    {
      id: 'bunker-assault', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'bunker',
      run: (bb) => bb.later(8, () => bb.say('Radio', side(bb,
        'Engineers forward with the charges and the flamethrowers! Work in from the flanks, the blast walls cover the doors!',
        'They are at the command post! Hold every loophole! Tenno heika banzai!'))),
    },
    {
      id: 'zone-mortars', at: 300, repeat: 200, jitter: 60,
      run: (bb) => {
        const zn = bb.mission.activeCapture?.zone?.def;
        if (!zn || zn.id === 'seawall') return;
        bb.say('Radio', side(bb, `Japanese mortars on ${zn.id === 'airfield' ? 'the airstrip' : 'the bunker'}!`, 'Our mortars are firing on the enemy.'));
        barrage(bb, { x: zn.x, z: zn.z - 30 }, 50, 5, 4, null, 14, { firing: JP });
      },
    },
    {
      // the runway: where the Marines cross it, the Japanese sweep it from the far side
      id: 'runway-fire', at: 200, repeat: 30, jitter: 10,
      run: (bb) => {
        if (bb.mission.activeCapture?.zone?.def.id !== 'airfield') return;
        const x = T.zones.airfield.x + rand(bb.rng, -60, 60);
        barrage(bb, { x, z: RUNWAY.z - rand(bb.rng, 0, 20) }, 25, 3, 1, null, 8, { firing: JP });
      },
    },
  ];
}
