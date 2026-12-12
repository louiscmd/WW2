// Second Battle of El Alamein, 24 October 1942 (Operation Lightfoot): the Battle Mode battle and its event script.
// The British Eighth Army (XXX Corps: 51st Highland and 2nd New Zealand Divisions, the sappers of the 10th Armoured
// Division in the Boat, Bottle and Hat lanes) against the German-Italian line on Miteirya Ridge. Layout in
// src/sim/terrains/alamein.ts, map in src/world/maps/alamein.ts. The British are the Allied team (Faction.Poland in
// the engine, scenario.nations maps it to 'UK'), the Afrika Korps the Axis team.
import {
  AdditiveBlending, CanvasTexture, Color, CylinderGeometry, DoubleSide, Mesh, ShaderMaterial, Sprite, SpriteMaterial, Vector3,
} from 'three';
import { audio } from '../../core/audio';
import { Faction } from '../../sim/ballistics';
import type { EmplacedSpec } from '../../sim/emplaced';
import { ALAMEIN, LANES, MINE_CELL, mineInCell } from '../../sim/terrains/alamein';
import { alameinFires, alameinWrecks } from '../../world/maps/alamein';
import type { Battle } from '../battle';
import { barrage, distantGuns, ScriptedEvent, smoke } from '../events';
import { rand } from '../fireplan';
import type { ScenarioDef } from '../scenarios';

const UK = Faction.Poland;
const DE = Faction.Germany;

const side = (b: Battle, uk: string, de: string): string => (b.playerFaction === UK ? uk : de);

/**
 * El Alamein, first light on 24 October 1942. A Battle Mode battle (Britain against Germany, either side, against AI
 * or online). The British attack west from their start line through the minefields along the three swept lanes
 * (Boat, Bottle, Hat; taped and lit), and take three objectives in turn: the Axis outpost line behind the forward
 * belt, the strongpoint behind the main belt (the Devil's Gardens) with its 88, and the crest of Miteirya Ridge. Off
 * the lanes the ground is mined: a man who strays into the gardens may tread on an S-mine. No tanks on call (the
 * armour was still jammed in the lanes behind the infantry at dawn); the Shermans of the 9th Armoured Brigade burn on
 * the forward slope of the ridge.
 */
export function alameinBattle(): ScenarioDef {
  const A = ALAMEIN, S = A.spawns, Z = A.zones;
  return {
    id: 'battle-alamein', title: 'El Alamein', subtitle: 'Miteirya Ridge, Operation Lightfoot', date: '24 October 1942',
    mode: 'infantry', map: 'alamein',
    attacker: UK, playable: [UK, DE],
    nations: { [UK]: 'UK', [DE]: 'DE' },
    // 26 min: in AI-vs-AI runs the ridge fell between about 1240 and 1520 s; at 23 min most attacks ran out of time
    timeLimitS: 1560,
    // the infantry of two divisions behind the barrage against a thin, dug-in line with its machine guns and mortars
    tickets: { [UK]: 800, [DE]: 380 },
    infantry: { [UK]: 84, [DE]: 40 },
    registeredFire: 1.0,
    // first light after the night of the barrage: the sun just up in the east behind the British, the air thick with
    // the dust and smoke of the guns hanging over the plain (the sun low in the Axis gunners' eyes)
    atmosphere: {
      // (a low sun in dusty air: high turbidity and low rayleigh keep the sky a deep dawn blue fading to a pale, dusty
      // horizon instead of the bright blue of full day)
      sunAzimuth: 104, sunElevation: 6, sunColor: 0xffb47a, sunIntensity: 2.3, fogColor: 0xbfae94, fogDensity: 0.0014,
      turbidity: 16, rayleigh: 1.6, exposure: 0.62, shadowRange: 80, weather: ['clear'],
    },
    zones: [
      { id: 'outposts', name: 'Axis outpost line', x: Z.outposts.x, z: Z.outposts.z, radius: 46, captureTime: 70 },
      { id: 'strongpoint', name: 'Strongpoint (the 88)', x: Z.strongpoint.x, z: Z.strongpoint.z, radius: 50, captureTime: 75 },
      { id: 'ridge', name: 'Miteirya Ridge', x: Z.ridge.x, z: Z.ridge.z, radius: 46, captureTime: 85 },
    ],
    spawns: [
      { id: 'uk_base', name: 'Start line, Bottle track (2nd New Zealand Division)', kind: 'base', faction: UK, x: A.britishBase.x, z: A.britishBase.z, crate: true },
      { id: 'uk_north', name: 'Start line, Boat track (51st Highland Division)', kind: 'base', faction: UK, x: A.britishNorth.x, z: A.britishNorth.z, crate: true },
      { id: 'uk_south', name: 'Start line, Hat track', kind: 'base', faction: UK, x: A.britishSouth.x, z: A.britishSouth.z, crate: false },
      { id: 'uk_outposts', name: 'Captured outpost line', kind: 'fob', faction: UK, zone: 'outposts', x: S.uk_outposts.x, z: S.uk_outposts.z, crate: true },
      { id: 'uk_strongpoint', name: 'Beyond the Devil\'s Gardens', kind: 'fob', faction: UK, zone: 'strongpoint', x: S.uk_strongpoint.x, z: S.uk_strongpoint.z, crate: false },
      { id: 'de_base', name: 'Reserve behind the ridge (164th Light Division)', kind: 'base', faction: DE, x: A.axisBase.x, z: A.axisBase.z, crate: true },
      { id: 'de_outposts', name: 'Outpost line', kind: 'position', faction: DE, zone: 'outposts', x: S.ax_outposts.x, z: S.ax_outposts.z, crate: false, classes: [0, 1, 2, 4, 5] },
      { id: 'de_strongpoint', name: 'Strongpoint', kind: 'position', faction: DE, zone: 'strongpoint', x: S.ax_strongpoint.x, z: S.ax_strongpoint.z, crate: true, classes: [0, 1, 2, 4, 5, 6] },
      { id: 'de_ridge', name: 'Reverse slope of the ridge', kind: 'position', faction: DE, zone: 'ridge', x: S.ax_ridge.x, z: S.ax_ridge.z, crate: true },
      { id: 'de_station', name: 'Tel el Eisa halt', kind: 'position', faction: DE, x: S.ax_station.x, z: S.ax_station.z, crate: false },
    ],
    extraTanks: {}, motorPool: [], convoys: [],
    everyStep: (bb, dt) => alameinSky(bb, dt),
    briefing: {
      [UK]: 'First light, 24 October. The barrage has gone over and the Highlanders and New Zealanders are walking in behind it. The sappers have swept three lanes ' +
        'through the minefields, Boat, Bottle and Hat: white tape on both edges, lamps showing the lane\'s sign. Stay in the lanes: off them the ground is sown with ' +
        'S-mines. Take the outpost line behind the first belt, then the strongpoint behind the Devil\'s Gardens and its 88, then the crest of Miteirya Ridge. ' +
        'Rock and shell holes are the only cover; the armour is still stuck in the lanes behind you.',
      [DE]: 'The British barrage has lasted all night and their infantry is coming through the minefields at first light. Hold the outpost line behind the forward belt, ' +
        'the strongpoint behind the main belt with the 88, and Miteirya Ridge. They must come down their swept lanes: the machine guns and the mortars are laid on them. ' +
        'Our own gaps through the gardens are not marked; know where they are before you go forward.',
    },
    historical:
      'At 21:40 on 23 October 1942 some 880 guns of the Eighth Army opened the barrage of the Second Battle of El Alamein. Under a full moon the infantry of XXX Corps ' +
      'walked west through the Axis minefields while the sappers swept lanes for the armour, marked with tape and hurricane lamps (the 10th Armoured Division\'s lanes ' +
      'to Miteirya Ridge were Boat, Bottle and Hat). By dawn the 2nd New Zealand Division was on the ridge and the 51st Highland Division short of its final objective, ' +
      'with the tanks jammed in the lanes behind; the 9th Armoured Brigade lost many tanks on the forward slope. Twelve days of fighting followed before the Axis line ' +
      'broke. The ground is compressed: the railway and the coast road ran some 8-10 km north of the ridge.',
  };
}

// ------------------------------------------------------------------------------------------- the sky of the barrage

interface Flare { s: Sprite; t: number; life: number; vx: number; vz: number; vy: number }
interface Sky {
  beams: Mesh[];
  flares: Flare[];
  flashes: Sprite[];
  nextFlare: number;
  nextFlash: number;
  time: number;
}
const skies = new WeakMap<Battle, Sky>();

let glowTex: CanvasTexture | null = null;
function glowTexture(): CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.15, 'rgba(255,255,255,0.85)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  glowTex = new CanvasTexture(c);
  return glowTex;
}

/**
 * A searchlight beam: brightest along its axis and at the lamp, fading out toward its soft edges and up into the
 * haze (a flat-shaded cone read as hard white streaks against the dawn sky).
 */
function beamMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { opacity: { value: 0.08 }, color: { value: new Color(0xcfd6e6) } },
    vertexShader: `
      varying float vAlong;
      varying float vFacing;
      varying float vDist;
      void main() {
        vAlong = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float opacity;
      uniform vec3 color;
      varying float vAlong;
      varying float vFacing;
      varying float vDist;
      void main() {
        float edge = pow(vFacing, 1.5);
        // faint at the lamp (far off behind the start line, it would draw a hard line up from the horizon), fullest
        // a few hundred metres up, gone into the haze at the top; dimmer the farther the stretch is from the eye
        float fade = smoothstep(0.0, 0.3, vAlong) * pow(1.0 - vAlong, 1.4);
        float haze = exp(-vDist / 1400.0);
        gl_FragColor = vec4(color * opacity * edge * fade * haze * 2.2, 1.0);
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
}

function makeSky(bb: Battle): Sky {
  const scene = bb.world.scene;
  // the searchlights behind the British line: beams thrown up and crossed over the axis of the advance
  // ("Monty's moonlight"), fading as the day comes
  const beams: Mesh[] = [];
  const beamGeo = new CylinderGeometry(70, 1.2, 2600, 24, 1, true);
  beamGeo.translate(0, 1300, 0);
  for (const [x, z, yaw, tilt] of [[1500, -380, 0.35, 0.62], [1500, 420, -0.35, 0.62], [1900, 40, 0, 0.5]] as const) {
    const m = new Mesh(beamGeo, beamMaterial());
    m.position.set(x, bb.world.heightAt(Math.min(x, 790), z) + 2, z);
    // lean west (toward the enemy) and in toward the centre line
    m.rotation.set(yaw, 0, tilt, 'YXZ');
    m.frustumCulled = false;
    m.renderOrder = 2;
    scene.add(m);
    beams.push(m);
  }
  const flares: Flare[] = [];
  for (let i = 0; i < 5; i++) {
    const s = new Sprite(new SpriteMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
    s.scale.setScalar(0.001);
    s.position.set(0, -500, 0);
    scene.add(s);
    flares.push({ s, t: 0, life: 0, vx: 0, vz: 0, vy: 0 });
  }
  const flashes: Sprite[] = [];
  for (let i = 0; i < 6; i++) {
    const s = new Sprite(new SpriteMaterial({ map: glowTexture(), color: 0xffb060, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false }));
    s.position.set(0, -500, 0);
    s.scale.setScalar(160);
    scene.add(s);
    flashes.push(s);
  }
  return { beams, flares, flashes, nextFlare: 1, nextFlash: 0.3, time: 0 };
}

/**
 * The sky of the battle, on every machine (visual only, not synced): the searchlight beams fading with the dawn, Very
 * lights and parachute flares going up over the Axis line and drifting down, and the flashes of the British guns along
 * the eastern horizon.
 */
function alameinSky(bb: Battle, dt: number): void {
  let sky = skies.get(bb);
  if (!sky) skies.set(bb, (sky = makeSky(bb)));
  sky.time += dt;
  const dawn = 1 - Math.min(1, sky.time / 420);
  for (const m of sky.beams) (m.material as ShaderMaterial).uniforms.opacity.value = 0.022 + 0.06 * dawn;
  // flares: one every 6-14 s from somewhere along the Axis positions, a green or white Very light or a parachute flare
  sky.nextFlare -= dt;
  if (sky.nextFlare <= 0) {
    sky.nextFlare = 6 + Math.random() * 8;
    const f = sky.flares.find((q) => q.t >= q.life);
    if (f) {
      const x = -420 + Math.random() * 760, z = -500 + Math.random() * 1000;
      const para = Math.random() < 0.45;
      f.s.position.set(x, bb.world.heightAt(x, z) + 2, z);
      f.vx = 12 + Math.random() * 10;
      f.vz = (Math.random() - 0.5) * 8;
      f.vy = para ? 55 : 42;
      f.t = 0;
      f.life = para ? 34 : 9;
      (f.s.material as SpriteMaterial).color = new Color(para ? 0xfff6e0 : Math.random() < 0.5 ? 0x9cff9c : 0xfff0c0);
    }
  }
  for (const f of sky.flares) {
    if (f.t >= f.life) { f.s.scale.setScalar(0.001); continue; }
    f.t += dt;
    const para = f.life > 20;
    if (f.vy > -2 || !para) f.vy -= 9.8 * dt * (para && f.vy < 0 ? 0.02 : 1);
    if (para && f.vy < -2) f.vy = -2;
    f.s.position.x += f.vx * dt;
    f.s.position.z += f.vz * dt;
    f.s.position.y += f.vy * dt;
    f.vx *= 1 - 0.5 * dt;
    const k = Math.min(1, f.t / 0.6) * (1 - Math.max(0, (f.t - f.life + 3) / 3));
    f.s.scale.setScalar((para ? 26 : 14) * k * (0.9 + 0.2 * Math.random()));
    const ground = bb.world.heightAt(f.s.position.x, f.s.position.z);
    if (f.s.position.y < ground + 3) f.t = f.life;
  }
  // gun flashes on the eastern horizon (the barrage)
  sky.nextFlash -= dt;
  for (const s of sky.flashes) {
    const m = s.material as SpriteMaterial;
    m.opacity = Math.max(0, m.opacity - dt * 6);
  }
  if (sky.nextFlash <= 0) {
    sky.nextFlash = 0.12 + Math.random() * 0.5;
    const s = sky.flashes[Math.floor(Math.random() * sky.flashes.length)];
    const x = 2600 + Math.random() * 2600, z = -2200 + Math.random() * 4400;
    s.position.set(x, 40 + Math.random() * 30, z);
    s.scale.setScalar(140 + Math.random() * 160);
    (s.material as SpriteMaterial).opacity = (0.35 + Math.random() * 0.4) * (0.4 + 0.6 * dawn);
  }
}

// ------------------------------------------------------------------------------------------- the minefields

/** Mine-grid cells already set off (cell key). */
const sprung = new Set<number>();

/**
 * The S-mines (and Italian B2s) in the gardens go off under a man on foot: tested along the path he walked since
 * the last check, cell by cell of the mine grid, so a running man cannot step over one between two checks.
 */
function treadMines(bb: Battle, lastPos: WeakMap<object, { x: number; z: number }>): void {
  for (const s of bb.soldiers) {
    if (!s.alive || s.inVehicle) { lastPos.delete(s); continue; }
    const p = lastPos.get(s) ?? { x: s.center.x, z: s.center.z };
    const q = { x: s.center.x, z: s.center.z };
    lastPos.set(s, q);
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d > 25) continue; // a respawn or a teleport
    const n = Math.max(1, Math.ceil(d / 0.5));
    let seen = -1;
    for (let k = 0; k <= n; k++) {
      const x = p.x + ((q.x - p.x) * k) / n, z = p.z + ((q.z - p.z) * k) / n;
      const i = Math.floor(x / MINE_CELL), j = Math.floor(z / MINE_CELL);
      const key = i * 100003 + j;
      if (key === seen) continue;
      seen = key;
      if (sprung.has(key)) continue;
      const m = mineInCell(i, j);
      if (!m || Math.hypot(m.x - x, m.z - z) > 0.85) continue;
      sprung.add(key);
      // the S-mine jumps to waist height before it bursts
      const y = bb.world.col.heightAt(m.x, m.z);
      bb.effects.dust(new Vector3(m.x, y + 0.1, m.z), 0x9a8a6a, 1.2);
      bb.later(0.35, () => bb.explode(new Vector3(m.x, y + 0.9, m.z), 1.6, null, {}));
      break;
    }
  }
}

// ------------------------------------------------------------------------------------------- the Axis fire

/** When each mortar pit fires next (b.time), by post. */
const mortarNext = new Map<object, number>();

/** British soldiers on foot, out in the open east of x (not in a building). */
const britishInOpen = (bb: Battle, eastOf: number): { pos: Vector3 }[] =>
  bb.soldiers.filter((s) => s.alive && s.faction === UK && !s.inVehicle && s.pos.x > eastOf);

/**
 * The mortars of the Axis line: a pit with a man of its crew alive at it fires every 20-32 s on British infantry 120-650 m
 * east of it (the lanes were registered), bursting within 6-24 m of the man after the bomb's flight. Never where its own
 * men are close.
 */
function mortarCrews(bb: Battle): void {
  for (const p of bb.posts) {
    if (p.kind !== 'mortar') continue;
    if ((mortarNext.get(p) ?? 0) > bb.time) continue;
    if (!p.men.some((m) => m.alive && m.faction === DE && Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < 9)) continue;
    const targets = britishInOpen(bb, p.x + 120).filter((s) => s.pos.x < p.x + 650);
    if (!targets.length) continue;
    mortarNext.set(p, bb.time + rand(bb.rng, 20, 32));
    const t = targets[Math.floor(bb.rng.next() * targets.length)];
    const a = rand(bb.rng, 0, Math.PI * 2), r = rand(bb.rng, 6, 24);
    const x = t.pos.x + Math.cos(a) * r, z = t.pos.z + Math.sin(a) * r;
    const from = new Vector3(p.x, bb.world.col.heightAt(p.x, p.z) + 1.2, p.z);
    audio.shot('cannon', from);
    bb.effects.muzzleFlash(from, new Vector3(0.5, 1, 0).normalize(), 1.5);
    bb.later(rand(bb.rng, 10, 16), () => {
      if (bb.mission.result) return;
      for (const s of bb.soldiers) if (s.alive && s.faction === DE && Math.hypot(s.pos.x - x, s.pos.z - z) < 18) return;
      bb.explode(new Vector3(x, bb.world.col.heightAt(x, z) + 0.2, z), 0.55, null, {});
    });
  }
}

/** Where the barrage or the Axis guns fall: the ground in front of the objective now contested. */
const zoneOf = (bb: Battle): { id: string; x: number; z: number } | null => {
  const z = bb.mission.activeCapture?.zone?.def;
  return z ? { id: z.id, x: z.x, z: z.z } : null;
};

const zoneName = (id: string | undefined): string =>
  id === 'outposts' ? 'the outpost line' : id === 'strongpoint' ? 'the strongpoint' : 'the ridge';

/** A point on a lane between the start line and the contested objective (the Axis defensive fire on the gaps). */
function laneTarget(bb: Battle): { x: number; z: number } {
  const zn = zoneOf(bb);
  const l = LANES[Math.floor(bb.rng.next() * LANES.length)];
  const x = rand(bb.rng, (zn?.x ?? 0) + 60, Math.min(ALAMEIN.startLineX, (zn?.x ?? 0) + 380));
  let z = l.points[0].z;
  for (let i = 0; i + 1 < l.points.length; i++) {
    const a = l.points[i], c = l.points[i + 1];
    if (x <= a.x && x >= c.x) z = a.z + ((c.z - a.z) * (x - a.x)) / (c.x - a.x);
  }
  return { x, z: z + rand(bb.rng, -12, 12) };
}

/**
 * El Alamein events: the British barrage lifting from objective to objective, the Axis guns and mortars on the lanes,
 * the 88 in the strongpoint firing down them until it is taken, the minefields, the burning wrecks of the night, the
 * guns all along the front, the radio of the morning.
 */
export function alameinEvents(): ScriptedEvent[] {
  const A = ALAMEIN;
  const lastPos = new WeakMap<object, { x: number; z: number }>();
  const britishGuns = (bb: Battle): Vector3 => new Vector3(rand(bb.rng, 3500, 6000), 10, rand(bb.rng, -1500, 1500));
  return [
    {
      id: 'opening', at: 3, jitter: 2,
      run: (bb) => bb.say('Radio', side(bb,
        'The barrage is lifting. Up and forward, keep to the tape! Lamps mark the lanes: Boat, Bottle and Hat. Anything off the tape is mined.',
        'Tommies at the start line, coming down their gaps! All positions, stand to. Fire on the lanes!')),
    },
    {
      id: 'burning', at: 1,
      run: (bb) => {
        sprung.clear();
        mortarNext.clear();
        // a man is picked out to 400 m across the gravel at first light (shimmer, dust and the sun in the gunners' eyes),
        // not to the 700-900 m of a beach watched for weeks: the guns of this battle only, by their own copy of the spec
        for (const g of bb.emplaced) if (!g.spec.antiAircraft && g.spec.aiRange > 400) (g as { spec: EmplacedSpec }).spec = { ...g.spec, aiRange: 400 };
        for (const w of alameinWrecks) {
          const t = bb.placeTankWreck(w.faction, w.id, w.x, w.z, w.yaw, w.turret);
          // the Sherman model carries the US Army's white stars: British Shermans of 1942 had none
          if (w.faction === UK) {
            t.model.traverse((o) => {
              const m = (o as Mesh).material;
              if ((o as Mesh).isMesh && !Array.isArray(m) && m?.name === 'decal_white') o.visible = false;
            });
          }
          smoke(bb, w.x, w.z, w.burning ? 1.6 : 0.9);
          if (w.burning) {
            const p = new Vector3(w.x, bb.world.col.heightAt(w.x, w.z) + 1.6, w.z);
            bb.effects.burn(() => p, 3600, 'fire', 0.9);
          }
        }
        for (const f of alameinFires) {
          smoke(bb, f.x, f.z, f.fire ? 1.2 : 0.7);
          if (f.fire) {
            const p = new Vector3(f.x, bb.world.col.heightAt(f.x, f.z) + 1.2, f.z);
            bb.effects.burn(() => p, 3600, 'fire', 0.7);
          }
        }
        // the smoke and dust of the night's barrage hanging over the Axis line
        smoke(bb, A.outposts.x - 20, A.outposts.z - 60, 2.2);
        smoke(bb, A.strongpoint.x + 10, A.strongpoint.z + 90, 2.4);
        smoke(bb, A.ridgeX(-60) + 30, -60, 2.0);
      },
    },
    {
      // the 51st Highland Division went in with its pipers playing
      id: 'pipers', at: 25, jitter: 8,
      run: (bb) => bb.say('Radio', side(bb,
        'The Highlanders are going in on the right with the pipes. Keep up with them!',
        'They are coming in on the north side with bagpipes. Hold your fire until they reach the wire.')),
    },
    // the barrage: the British guns walking their fire onto the objective now contested and the ground behind it
    {
      id: 'barrage', at: 15, repeat: 80, jitter: 20,
      run: (bb) => {
        const zn = zoneOf(bb);
        if (!zn) return;
        if (bb.rng.next() < 0.5) bb.say('Radio', side(bb, `The guns are on ${zoneName(zn.id)}. Get up close behind the barrage!`, `British artillery on ${zoneName(zn.id)}! Into the dugouts!`));
        barrage(bb, { x: zn.x - 15, z: zn.z + rand(bb.rng, -50, 50) }, 80, 8, 9, britishGuns(bb), 22, { firing: UK });
      },
    },
    // the Axis guns on the lanes (the gaps were where the British had to come)
    {
      id: 'de-art', at: 50, repeat: 70, jitter: 20,
      run: (bb) => {
        const t = laneTarget(bb);
        if (bb.rng.next() < 0.35) bb.say('Radio', side(bb, 'Shelling on the lanes! Keep moving, do not bunch at the gaps!', 'Our batteries are firing on the gaps in the minefield.'));
        barrage(bb, t, 50, 6, 8, null, 16, { firing: DE });
      },
    },
    { id: 'mortar-crews', at: 14, repeat: 1.3, jitter: 0.3, run: (bb) => mortarCrews(bb) },
    {
      // the 88 in the strongpoint firing east down the lanes, until the strongpoint is taken
      id: 'eighty-eight', at: 40, repeat: 28, jitter: 8,
      run: (bb) => {
        if (bb.zoneOwner('strongpoint') === UK) return;
        const g = A.gun88;
        const targets = britishInOpen(bb, g.x + 70).filter((s) => s.pos.x < g.x + 900 && Math.abs(Math.atan2(s.pos.z - g.z, s.pos.x - g.x)) < 0.6);
        if (!targets.length) return;
        const t = targets[Math.floor(bb.rng.next() * targets.length)];
        const from = new Vector3(g.x + 3, bb.world.col.heightAt(g.x, g.z) + 1.9, g.z);
        const p = new Vector3(t.pos.x + rand(bb.rng, -10, 10), 0, t.pos.z + rand(bb.rng, -10, 10));
        const pp = bb.playerPosition();
        if (pp && Math.hypot(pp.x - p.x, pp.z - p.z) < 6) return;
        p.y = bb.world.col.heightAt(p.x, p.z) + 0.4;
        bb.effects.muzzleFlash(from, new Vector3(1, 0, 0), 10);
        audio.shot('tankGun', from);
        bb.later(Math.hypot(p.x - from.x, p.z - from.z) / 820, () => bb.explode(p, 1.0, null, {}));
      },
    },
    {
      id: 'eighty-eight-warn', at: 75, jitter: 10,
      run: (bb) => bb.say('Radio', side(bb, 'There is an eighty-eight dug in at the strongpoint firing down the lanes! Use the shell holes and keep moving!', 'The eighty-eight is firing down their lanes.')),
    },
    {
      id: 'mines', at: 2, repeat: 0.25, jitter: 0,
      run: (bb) => treadMines(bb, lastPos),
    },
    // the guns all along the front: the barrage of 880 guns to the east, the fighting north at Tel el Eisa and south
    { id: 'barrage-rumble', at: 4, repeat: 2.2, jitter: 1, run: (bb) => distantGuns(bb, rand(bb.rng, 70, 110), rand(bb.rng, 3500, 7000)) },
    { id: 'front-rumble', at: 9, repeat: 6, jitter: 3, run: (bb) => distantGuns(bb, bb.rng.next() < 0.5 ? rand(bb.rng, 340, 20) : rand(bb.rng, 160, 200), rand(bb.rng, 2500, 5000)) },
    {
      id: 'outposts-taken', when: (bb) => bb.zoneOwner('outposts') === UK,
      run: (bb) => bb.say('Radio', side(bb, 'Outpost line taken. Sappers forward to the main belt! Follow the tape through the gardens to the strongpoint.',
        'The outpost line has fallen. Hold them in the main minefield!')),
    },
    {
      id: 'armour-jammed', when: (bb) => bb.zoneOwner('outposts') === UK,
      run: (bb) => bb.later(40, () => bb.say('Radio', side(bb, 'The armour is jammed nose to tail in the lanes behind us. We go on without it.', 'Their tanks are stuck in the minefield gaps. Only infantry is coming.'))),
    },
    {
      id: 'strongpoint-taken', when: (bb) => bb.zoneOwner('strongpoint') === UK,
      run: (bb) => bb.say('Radio', side(bb, 'The eighty-eight is silent. On to the ridge, the last belt is thin: stay on the tape!', 'The strongpoint is lost. Everything onto Miteirya Ridge!')),
    },
    {
      id: 'ridge-attack', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'ridge',
      run: (bb) => bb.later(10, () => bb.say(side(bb, 'Brigade', 'Radio'), side(bb,
        'Get onto the crest before the sun is up. The Kiwis are on the ridge to your left. Dig in among the rocks when you are there.',
        'The British are climbing the forward slope. Counter-attack from the reverse slope, throw them off the crest!'))),
    },
    {
      id: 'zone-mortars', at: 280, repeat: 190, jitter: 50,
      run: (bb) => {
        const zn = zoneOf(bb);
        if (!zn || zn.id === 'outposts') return;
        bb.say('Radio', side(bb, `Mortars on ${zoneName(zn.id)}!`, `Our mortars are firing on ${zoneName(zn.id)}.`));
        barrage(bb, { x: zn.x + 50, z: zn.z }, 60, 5, 5, null, 14, { firing: DE });
      },
    },
  ];
}
