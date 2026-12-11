// Omaha Beach, 6 June 1944: the Battle Mode battle and its event script.
// The 116th Infantry Regiment (29th Division) with C Company, 2nd Ranger Battalion, against Widerstandsnester
// 70-73 of the 352nd and 716th Infantry Divisions at Dog Green and the Vierville draw. Layout in
// src/sim/terrains/omaha.ts, map in src/world/maps/omaha.ts. The US team is the Allied team (Faction.Poland
// in the engine, scenario.nations maps it to 'US').
import { Vector3 } from 'three';
import { audio } from '../../core/audio';
import { Faction } from '../../sim/ballistics';
import { bluffTopZ, OMAHA, shingleZ } from '../../sim/terrains/omaha';
import { omahaMines, omahaWallPlug, omahaWrecks } from '../../world/maps/omaha';
import type { Battle } from '../battle';
import { barrage, distantGuns, ScriptedEvent, smoke } from '../events';
import { rand } from '../fireplan';
import { findMunition } from '../../sim/ballistics';
import type { LandingCraft } from '../../entities/boat';
import type { ScenarioDef } from '../scenarios';

const US = Faction.Poland;
const DE = Faction.Germany;

const side = (b: Battle, us: string, de: string): string => (b.playerFaction === US ? us : de);

/**
 * Omaha Beach, 6 June 1944. A Battle Mode battle (US against Germany, either side, against AI or online).
 * Three objectives in attack order: the shingle and the sea wall at Dog Green, the mouth of the Vierville draw
 * (WN 72), WN 70 on the bluff top. The Americans come in by landing craft (LCVPs, src/game/landing.ts): boats load
 * offshore in three lanes (Charlie, Dog Green, Dog White), run in under fire, ground on the sandbar and drop their ramps;
 * a player may also spawn in the shallows at the low-water line, as the men who got out of the first wave. Armour: the US side may deploy in an M4A1 Sherman (wading kit, at the waterline) or an M4A1
 * DD (out in the shallows, screen up); AI Shermans of the 743rd land with the waves and fire from the beach;
 * three knocked-out Shermans burn at the waterline. The German side has no tanks here (the 352nd had none on the
 * beach). Tanks cross the sea wall only through its gaps; the D-1 draw opens to them when the engineers blow the
 * anti-tank wall, after the draw is taken.
 */
export function omahaBattle(): ScenarioDef {
  const O = OMAHA, S = O.spawns, Z = O.zones;
  return {
    id: 'battle-omaha', title: 'Omaha Beach', subtitle: 'Dog Green, 6 June 1944', date: '6 June 1944',
    mode: 'infantry', map: 'omaha',
    attacker: US, playable: [US, DE],
    nations: { [US]: 'US', [DE]: 'DE' },
    timeLimitS: 1800,
    // the assault waves against a thin but dug-in garrison: many more Americans, and more of them to lose
    tickets: { [US]: 330, [DE]: 190 },
    infantry: { [US]: 30, [DE]: 20 },
    // H-Hour 06:30 (double summer time): the sun low in the east-north-east behind a low grey overcast, a grey sea
    atmosphere: {
      sunAzimuth: 95, sunElevation: 16, sunColor: 0xf3e6d0, sunIntensity: 2.5, fogColor: 0xa3a3a0, fogDensity: 0.0013,
      turbidity: 8, rayleigh: 1.6, exposure: 0.62, shadowRange: 80, weather: ['overcast'],
    },
    zones: [
      { id: 'seawall', name: 'Dog Green sea wall', x: Z.seawall.x, z: Z.seawall.z, radius: 42, captureTime: 45 },
      { id: 'draw', name: 'Vierville draw (WN 72)', x: Z.draw.x, z: Z.draw.z, radius: 40, captureTime: 70 },
      { id: 'bluff', name: 'Bluff top (WN 70)', x: Z.bluff.x, z: Z.bluff.z, radius: 40, captureTime: 90 },
    ],
    // the boat waves: most of the American reinforcements come in by LCVP, a new boat in every lane every few seconds
    landing: {
      faction: US, aiShare: 0.85, cap: 8,
      lanes: [
        { id: 'dog_green', name: 'Dog Green', x: -170, z: O.lowWaterZ - 18, fromZ: O.lowWaterZ - 210, spread: 26 },
        { id: 'charlie', name: 'Charlie', x: -470, z: O.lowWaterZ - 18, fromZ: O.lowWaterZ - 210, spread: 20 },
        { id: 'dog_white', name: 'Dog White', x: 60, z: O.lowWaterZ - 18, fromZ: O.lowWaterZ - 210, spread: 26 },
      ],
    },
    spawns: [
      { id: 'us_boat_dg', name: 'Boat wave, Dog Green', kind: 'boat', lane: 'dog_green', faction: US, x: -170, z: O.lowWaterZ - 3, crate: false },
      { id: 'us_boat_ch', name: 'Boat wave, Charlie', kind: 'boat', lane: 'charlie', faction: US, x: -470, z: O.lowWaterZ - 3, crate: false },
      { id: 'us_boat_dw', name: 'Boat wave, Dog White', kind: 'boat', lane: 'dog_white', faction: US, x: 60, z: O.lowWaterZ - 3, crate: false },
      { id: 'us_beach', name: 'Dog Green (116th Infantry)', kind: 'base', faction: US, x: O.usBeach.x, z: O.usBeach.z, crate: true },
      { id: 'us_beach_w', name: 'Charlie (C Company, 2nd Rangers)', kind: 'base', faction: US, x: O.usBeachWest.x, z: O.usBeachWest.z, crate: false },
      { id: 'us_beach_e', name: 'Dog White (116th Infantry)', kind: 'base', faction: US, x: O.usBeachEast.x, z: O.usBeachEast.z, crate: false },
      { id: 'us_seawall', name: 'Under the sea wall (Dog Green)', kind: 'fob', faction: US, zone: 'seawall', x: S.us_seawall.x, z: S.us_seawall.z, crate: true },
      { id: 'us_draw', name: 'Foot of the bluff (behind the villas)', kind: 'fob', faction: US, zone: 'draw', x: S.us_draw.x, z: S.us_draw.z, crate: false },
      { id: 'de_base', name: 'Reserve (352nd Division, bocage)', kind: 'base', faction: DE, x: O.germanBase.x, z: O.germanBase.z, crate: true },
      { id: 'de_villas', name: 'Villas on the promenade', kind: 'position', faction: DE, zone: 'seawall', x: S.de_villas.x, z: S.de_villas.z, crate: false, classes: [0, 1, 2, 4, 5] },
      { id: 'de_wn72', name: 'WN 72 (up the draw)', kind: 'position', faction: DE, zone: 'draw', x: S.de_wn72.x, z: S.de_wn72.z, crate: true, classes: [0, 1, 2, 4, 5, 6] },
      { id: 'de_wn70', name: 'WN 70 (behind the bluff)', kind: 'position', faction: DE, zone: 'bluff', x: S.de_wn70.x, z: S.de_wn70.z, crate: true },
      { id: 'de_vierville', name: 'Vierville-sur-Mer', kind: 'position', faction: DE, x: S.de_vierville.x, z: S.de_vierville.z, crate: true },
    ],
    extraTanks: {}, motorPool: [], convoys: [],
    everyStep: (bb, dt) => breachTimer(bb, dt),
    briefing: {
      [US]: 'H-Hour, 06:30. A Company of the 116th lands at Dog Green, the Rangers of C Company at Charlie on the right. Pick a boat wave to come in by LCVP ' +
        '(stay down below the gunwale, the ramp drops when she grounds; F at the ramp drops it at once), or the waterline to start in the surf. Get off the beach: through the obstacles, ' +
        'over the shingle to the sea wall, then the mouth of the Vierville draw and its casemates, then WN 70 on the bluff top. Do not stop on the open sand, ' +
        'use the obstacles and shell holes, keep moving in the water. The draw is shut by a concrete wall: climb the bluffs. Mines on the slopes: watch for the signs. ' +
        'Shermans of the 743rd Tank Battalion land with you: deploy in one at the beach (a DD swims in from the shallows). They cross the sea wall only at its gaps; ' +
        'the engineers will blow the wall in the draw once it is taken.',
      [DE]: 'The 352nd Infantry Division holds the bluffs over the beach at Vierville. The Americans are landing at low tide. Hold the sea wall and the villas, the ' +
        'casemates of WN 72 at the draw, and WN 70 on the bluff top. Machine guns in the Tobruks cover the beach; the 88 at the draw fires along it. ' +
        'American tanks are coming ashore: the 88 and the 50 mm at the draw, and Panzerfausts at close range, are what stops them.',
    },
    historical:
      'On 6 June 1944 A Company of the 116th Infantry, 29th Division, landed at Dog Green in front of the Vierville draw and was almost destroyed within minutes; ' +
      'C Company of the 2nd Ranger Battalion landed on its right at Charlie and climbed the bluff. Small groups of the 116th and the 5th Rangers got up the ' +
      'bluffs between the strongpoints in the morning, and the D-1 draw was opened in the afternoon after destroyers shelled the strongpoints from close in. The 1st ' +
      'Division\'s 16th Infantry landed at Easy Red, further east. The ground is compressed: the Les Moulins draw stands much closer to Vierville than it did.',
  };
}

/** The 743rd's Shermans still to come ashore after the first wave lands, and how many fight on the beach at once. */
const TANK_WAVE_EVERY = 200;
const AI_TANKS_MAX = 3;

/** Lands an AI Sherman at x: a DD out in the shallows (screen up) or a wading tank from an LCT at the waterline. */
function landSherman(bb: Battle, x: number, dd: boolean): void {
  const O = OMAHA;
  const z = dd ? O.lowWaterZ - rand(bb.rng, 40, 60) : O.lowWaterZ + rand(bb.rng, 0, 8);
  // to the shingle in front of the fight, where they stood and fired at the strongpoints on 6 June
  const ox = x + rand(bb.rng, -20, 20);
  bb.landAITank(US, dd ? 'm4a1dd' : 'm4a1', x, z, Math.PI + rand(bb.rng, -0.15, 0.15), { x: ox, z: shingleZ(ox) - rand(bb.rng, 16, 26) }, 10);
}

/** Seconds since the draw was taken (the engineers prepare the charges), -1 while it is not. */
let breachClock = -1;

/**
 * The engineers blow the anti-tank wall across the D-1 draw some time after it is taken (on 6 June it was blown in
 * the evening): the plug over the road goes, so the tanks can drive up the Vierville road. Runs on every machine.
 */
function breachTimer(bb: Battle, dt: number): void {
  steerLandingTanks(bb);
  const plug = omahaWallPlug;
  if (plug.blown || !plug.mesh) return;
  if (bb.zoneOwner('draw') !== US) {
    breachClock = -1;
    return;
  }
  breachClock = breachClock < 0 ? 0 : breachClock + dt;
  if (breachClock < 25) return;
  plug.blown = true;
  for (const c of plug.colliders) bb.world.col.removeBox(c);
  plug.mesh.visible = false;
  const y = bb.world.col.heightAt(plug.x, plug.z);
  for (const dx of [-2.5, 0, 2.5]) {
    const p = new Vector3(plug.x + dx, y + 1.2, plug.z);
    if (bb.netClient) bb.effects.explosion(p, 25);
    else bb.explode(p, 25, null, {});
  }
  const r = 14;
  bb.world.nav?.reopen(plug.x - r, plug.x + r, plug.z - r, plug.z + r);
  bb.world.navVehicle?.reopen(plug.x - r, plug.x + r, plug.z - r, plug.z + r);
  bb.say('Radio', side(bb, 'Engineers have blown the anti-tank wall in the draw! Tanks, up the Vierville road!',
    'The Americans have blown the wall in the draw. Their tanks will come up the road!'));
}

/**
 * The AI Shermans leave the beach by the D-1 draw, not up the bluff faces: sent on to the bluff top they wait at the
 * mouth of the draw until the wall is blown, then drive up the Vierville road before turning for WN 70.
 */
function steerLandingTanks(bb: Battle): void {
  if (bb.netClient || bb.mission.activeCapture?.zone?.def.id !== 'bluff') return;
  const O = OMAHA, road = { x: -312, z: 0 };
  for (const [t, ai] of bb.tankAI) {
    if (!t.alive || t.tag !== 'landing' || !ai.objective) continue;
    const want = !omahaWallPlug.blown ? { x: O.zones.draw.x, z: O.zones.draw.z } : t.pos.z < road.z - 15 ? road : null;
    if (want && Math.hypot(ai.objective.x - want.x, ai.objective.z - want.z) > 20) ai.objective = { ...want };
    else if (!want && Math.hypot(ai.objective.x - O.zones.bluff.x, ai.objective.z - O.zones.bluff.z) > 30) ai.objective = { x: O.zones.bluff.x, z: O.zones.bluff.z };
  }
}

/** A boat running in (or on the beach with its ramp still up) within `range` m of its landing point, at random. */
function pickBoat(bb: Battle, range: number, grounded: boolean): LandingCraft | null {
  const list = bb.boats.filter((bt) => bt.alive && (bt.run.phase === 'underway' || (grounded && (bt.run.phase === 'grounded' || bt.run.phase === 'opening')))
    && Math.hypot(bt.target.x - bt.pos.x, bt.target.z - bt.pos.z) < range);
  return list.length ? list[Math.floor(bb.rng.next() * list.length)] : null;
}

/** The machine-gun nests on the bluffs that cover the beach (the Tobruks of WN 70-73). */
const MG_NESTS = (): { x: number; z: number }[] => [OMAHA.wn73, { x: -330, z: OMAHA.casemate88.z - 4 }, OMAHA.wn71, OMAHA.wn70, { x: 80, z: bluffTopZ(80) - 10 }];

/**
 * A burst from the nearest machine-gun nest at a boat's ramp: real rounds (they ring off the steel, the men standing up
 * above the gunwale are hit), aimed with the drop over the range and a gunner's dispersion.
 */
function mgBurst(bb: Battle, bt: LandingCraft): void {
  let nest = MG_NESTS()[0], best = Infinity;
  for (const n of MG_NESTS()) {
    const d = Math.abs(n.x - bt.pos.x);
    if (d < best) {
      best = d;
      nest = n;
    }
  }
  const from = new Vector3(nest.x + rand(bb.rng, -15, 15), 0, nest.z);
  from.y = bb.world.col.heightAt(from.x, from.z) + 1.0;
  const m = findMunition('792_ss');
  const v = 740;
  const n = 4 + Math.floor(bb.rng.next() * 6);
  audio.shot('mg', from);
  for (let i = 0; i < n; i++) {
    bb.later(i * 0.05, () => {
      if (!bt.alive) return;
      // the ramp (or over it: the heads in the well), led for the boat's way
      const aim = bt.toWorld(new Vector3(rand(bb.rng, -1.4, 1.4), rand(bb.rng, 0.8, 2.9), -5.3 - rand(bb.rng, 0, 3)));
      const d = aim.distanceTo(from);
      const tof = d / v;
      aim.addScaledVector(bt.forward(), Math.max(0, bt.speed) * tof);
      aim.y += 0.5 * 9.81 * tof * tof;
      const disp = d * 0.004;
      aim.x += rand(bb.rng, -disp, disp);
      aim.y += rand(bb.rng, -disp, disp) * 0.6;
      const dir = aim.sub(from).normalize();
      bb.fire({ origin: from.clone(), velocity: dir.multiplyScalar(v), munition: m, source: null, tracer: i % 4 === 0 });
    });
  }
}

/** Distance from (px, pz) to the segment (ax, az)-(bx, bz). */
function segDist(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
  return Math.hypot(ax + vx * t - px, az + vz * t - pz);
}

/** Where the Germans fire on the beach: the sand just short of the current objective, or the shingle. */
function beachTarget(bb: Battle): { x: number; z: number } {
  const z = bb.mission.activeCapture?.zone?.def;
  const x = z ? z.x + rand(bb.rng, -80, 80) : rand(bb.rng, -400, 100);
  return { x, z: shingleZ(x) - rand(bb.rng, 10, 90) };
}

/**
 * Omaha Beach events: the naval gunfire on the bluffs before and after H-Hour (Texas, Arkansas and the
 * destroyers), German artillery and mortars on the beach, the 88 of WN 72 firing along it until the draw falls,
 * machine-gun fire all along the front, the burning vehicles at the waterline, the mines on the bluffs, the
 * radio of the morning.
 */
export function omahaEvents(): ScriptedEvent[] {
  const O = OMAHA;
  const ships = (bb: Battle): Vector3 => new Vector3(rand(bb.rng, -900, 600), 8, -2600);
  const lastPos = new WeakMap<object, { x: number; z: number }>();
  const zoneName = (id: string | undefined): string =>
    id === 'seawall' ? 'the sea wall' : id === 'draw' ? 'the draw' : 'the bluff top';
  return [
    {
      id: 'opening', at: 3, jitter: 2,
      run: (bb) => bb.say('Radio', side(bb,
        'Ramp down! Off the boat, into the water. Get across the sand, do not stop at the obstacles. Sea wall!',
        'Landing craft at the low-water line, Dog Green and Charlie! All positions, open fire!')),
    },
    // the naval bombardment lifted from the beach at H-Hour onto the bluffs and the draws
    // the 743rd lands with the first wave (its tanks touched down a few minutes before the infantry): two DDs carried
    // in close and a wading tank from an LCT, then more LCTs with the following waves
    {
      id: 'tanks-1', at: 6,
      run: (bb) => {
        landSherman(bb, -250, true);
        landSherman(bb, -150, false);
        landSherman(bb, -40, true);
        bb.say('Radio', side(bb, 'Tanks are ashore! The Shermans will give you fire from the waterline.', 'Tanks at the waterline! The 88 is to take them first.'));
      },
    },
    {
      id: 'tanks-wave', at: 6 + TANK_WAVE_EVERY, repeat: TANK_WAVE_EVERY, jitter: 30,
      run: (bb) => {
        const alive = bb.tanks.filter((t) => t.alive && t.faction === US && t.tag === 'landing').length;
        for (let i = alive; i < Math.min(alive + 2, AI_TANKS_MAX); i++) landSherman(bb, rand(bb.rng, -430, 60), false);
      },
    },
    {
      id: 'naval-1', at: 8, jitter: 3,
      run: (bb) => {
        bb.say('Radio', side(bb, 'The Navy is shelling the bluffs. Keep your heads down and keep going.', 'Ships are firing on the bluffs! Into the shelters!'));
        barrage(bb, { x: O.wn71.x, z: bluffTopZ(O.wn71.x) + 25 }, 70, 6, 30, ships(bb), 18, { firing: US });
      },
    },
    {
      id: 'naval-fire', at: 160, repeat: 210, jitter: 70,
      run: (bb) => {
        const pick = [O.wn73, O.wn71, O.wn70, O.wn68][Math.floor(bb.rng.next() * 4)];
        bb.say('Radio', side(bb, 'Destroyers close inshore, firing on the strongpoints!', 'Destroyers firing from close in! They are hitting the casemates!'));
        barrage(bb, { x: pick.x, z: bluffTopZ(pick.x) + 20 }, 60, 5, 26, ships(bb), 16, { firing: US });
      },
    },
    // German artillery and mortars, registered on the beach
    {
      id: 'de-art', at: 45, repeat: 120, jitter: 40,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Artillery on the beach! Mortars ranging on the shingle!', 'Our batteries are firing on the beach.'));
        barrage(bb, beachTarget(bb), 70, 6, 10, null, 20, { firing: DE });
      },
    },
    {
      id: 'mortars', at: 25, repeat: 55, jitter: 20,
      run: (bb) => barrage(bb, beachTarget(bb), 45, 3, 4, null, 8, { firing: DE }),
    },
    {
      // the 88 of WN 72 firing east along the beach, until the draw is taken
      id: 'wn72-88', at: 30, repeat: 22, jitter: 8,
      run: (bb) => {
        if (bb.zoneOwner('draw') === US) return;
        const from = new Vector3(O.casemate88.x + 6, bb.world.col.heightAt(O.casemate88.x, O.casemate88.z) + 1.4, O.casemate88.z);
        const x = O.casemate88.x + rand(bb.rng, 120, 520);
        const p = new Vector3(x, 0, shingleZ(x) - rand(bb.rng, 0, 160));
        p.y = bb.world.col.heightAt(p.x, p.z) + 0.4;
        const pp = bb.playerPosition();
        if (pp && Math.hypot(pp.x - p.x, pp.z - p.z) < 25) return;
        bb.effects.muzzleFlash(from, new Vector3(1, 0, 0), 10);
        audio.shot('tankGun', from);
        bb.later(Math.hypot(p.x - from.x, p.z - from.z) / 800, () => bb.explode(p, 9, null, { walls: true }));
      },
    },
    // the boats coming in: shells bursting among them (a direct hit sinks a boat), machine guns raking their ramps
    {
      id: 'boat-shells', at: 14, repeat: 4.5, jitter: 2.5,
      run: (bb) => {
        const bt = pickBoat(bb, 320, false);
        if (!bt) return;
        const mine = bb.playerBoat === bt;
        const direct = bb.rng.next() < (mine ? 0.025 : 0.07);
        const a = rand(bb.rng, 0, Math.PI * 2), r = direct ? rand(bb.rng, 0, 0.6) : rand(bb.rng, mine ? 12 : 7, 45);
        const lead = bt.forward().multiplyScalar(Math.max(0, bt.speed) * 1.5);
        const p = new Vector3(bt.pos.x + lead.x + Math.cos(a) * r, bb.world.terrain.waterLevel, bt.pos.z + lead.z + Math.sin(a) * r);
        if (direct) p.y = bt.pos.y + 1.2;
        bb.explode(p, 6, null);
      },
    },
    {
      id: 'boat-mg', at: 9, repeat: 0.9, jitter: 0.5,
      run: (bb) => {
        const bt = pickBoat(bb, 380, true);
        if (bt) mgBurst(bb, bt);
      },
    },
    {
      id: 'eighty-eight', at: 70, jitter: 10,
      run: (bb) => bb.say('Radio', side(bb, 'There is an eighty-eight in a casemate at the draw, firing right down the beach! Stay off the open sand!', 'The eighty-eight at WN 72 is firing along the beach.')),
    },
    // the Shermans burning at the waterline and the smoke of the burning grass on the bluffs
    {
      id: 'burning', at: 1,
      run: (bb) => {
        breachClock = -1;
        for (const w of omahaWrecks) bb.placeTankWreck(US, w.dd ? 'm4a1dd' : 'm4a1', w.x, w.z, w.yaw + Math.PI, w.turret);
        for (const w of omahaWrecks) smoke(bb, w.x, w.z, 1.5);
        smoke(bb, -60, bluffTopZ(-60) - 40, 2.4);
        smoke(bb, -380, bluffTopZ(-380) - 30, 2.0);
      },
    },
    {
      id: 'mg-ambience', at: 5, repeat: 3, jitter: 2,
      run: (bb) => {
        // distant machine guns all along the front (Easy Red and Fox to the east, the Pointe de la Percée to the west)
        if (bb.rng.next() < 0.5) distantGuns(bb, bb.rng.next() < 0.7 ? rand(bb.rng, 80, 110) : rand(bb.rng, 260, 290), rand(bb.rng, 1200, 2600));
      },
    },
    { id: 'ships', at: 12, repeat: 18, run: (bb) => distantGuns(bb, rand(bb.rng, 330, 390), rand(bb.rng, 3000, 6000)) },
    {
      // the mines on the bluff faces go off under a man: tested along the path he walked since the last check,
      // so a running man cannot step over one between two checks
      id: 'mines', at: 2, repeat: 0.25, jitter: 0,
      run: (bb) => {
        for (const s of bb.soldiers) {
          if (!s.alive || s.inVehicle) { lastPos.delete(s); continue; }
          const p = lastPos.get(s) ?? { x: s.center.x, z: s.center.z };
          lastPos.set(s, { x: s.center.x, z: s.center.z });
          for (const m of omahaMines) {
            if (!m.live || segDist(p.x, p.z, s.center.x, s.center.z, m.x, m.z) > 1) continue;
            m.live = false;
            bb.explode(new Vector3(m.x, bb.world.col.heightAt(m.x, m.z) + 0.2, m.z), 3.5, null, {});
          }
        }
      },
    },
    {
      id: 'easy-red', at: 120, jitter: 30,
      run: (bb) => bb.say('Radio', side(bb, 'Easy Red, the beach is too hot. Sixteenth Infantry pinned at the shingle. No one is getting off.', 'The enemy is pinned at the shingle along the whole beach.')),
    },
    {
      id: 'seawall-taken', when: (bb) => bb.zoneOwner('seawall') === US,
      run: (bb) => bb.say('Radio', side(bb, 'We are at the sea wall. Bangalores into the wire! Through the gaps, on to the draw!', 'The Americans are at the sea wall! Hold the draw!')),
    },
    {
      // Cota to the 5th Rangers at the sea wall west of Les Moulins, which gave the Rangers their motto
      id: 'rangers', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'draw',
      run: (bb) => bb.later(9, () => bb.say(side(bb, 'General Cota', 'Radio'), side(bb, 'Rangers, lead the way! Up the bluff west of the draw!', 'Rangers are climbing the bluff west of the draw!'))),
    },
    {
      id: 'draw-taken', when: (bb) => bb.zoneOwner('draw') === US,
      run: (bb) => bb.say('Radio', side(bb, 'WN 72 is silent. Engineers to the wall in the draw with the charges! Infantry, up the bluff to WN 70!', 'WN 72 has fallen. Hold the bluff top!')),
    },
    {
      // Cota, assistant commander of the 29th Division, on the Dog White sea wall that morning
      id: 'cota', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'bluff',
      run: (bb) => bb.later(9, () => bb.say(side(bb, 'General Cota', 'Radio'), side(bb,
        'Gentlemen, we are being killed on the beaches. Let us go inland and be killed.',
        'The Americans are climbing the bluffs between the strongpoints. Counter-attack at WN 70!'))),
    },
    {
      id: 'zone-art', at: 300, repeat: 200, jitter: 60,
      run: (bb) => {
        const z = bb.mission.activeCapture?.zone?.def;
        if (!z || z.id === 'seawall') return;
        bb.say('Radio', side(bb, `German mortars on ${zoneName(z.id)}!`, `Our mortars are firing on ${zoneName(z.id)}.`));
        barrage(bb, { x: z.x, z: z.z - 30 }, 60, 5, 5, null, 14, { firing: DE });
      },
    },
  ];
}
