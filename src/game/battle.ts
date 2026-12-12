// A battle session: loads the map, spawns forces, runs AI, projectiles, objectives, respawns and
// reports events to the HUD. Implements BattleContext for the entities.
import { Object3D, Vector3, WebGLRenderer } from 'three';
import { audio, EngineHandle } from '../core/audio';
import { Rng } from '../core/math';
import { customization, profile, saveProfile, settings, SoldierLook } from '../core/settings';
import { aiDensity } from '../core/quality';
import { Faction, opponent, type Munition } from '../sim/ballistics';
import { kit1939, profileOf, setActiveNations, sideName } from '../sim/nations';
import { AIRCRAFT, findAircraft, isBomber } from '../sim/flight';
import { findTank, fordDepth, type TankSpec } from '../sim/armor';
import { crateOptions, findWeapon, InfantryClass } from '../sim/infantry';
import { Mission } from '../sim/objectives';
import { COUNTRYSIDE, TERRAINS, walkFloor } from '../sim/terrain';
import { AircraftAI, TankAI } from '../ai/vehicleAI';
import { SoldierAI } from '../ai/soldierAI';
import { Squad } from '../ai/squad';
import { Aircraft } from '../entities/aircraft';
import { Effects } from '../entities/effects';
import { DebrisSystem } from '../entities/debris';
import { GrenadeSystem } from '../entities/grenade';
import type { GrenadeSpec } from '../sim/infantry';
import { AAGun } from '../entities/aaGun';
import { EmplacedGun, gunOf, loadEmplacedModels } from '../entities/emplacedGun';
import { EMPLACED, findEmplaced } from '../sim/emplaced';
import { CrewDirector } from '../ai/gunnerAI';
import type { Runway } from '../sim/autopilot';
import { compassHeadingDeg } from '../core/math';
import { ProjectileSystem } from '../entities/projectiles';
import { RiggedSoldier } from '../entities/riggedSoldier';
import { Soldier } from '../entities/soldier';
import { BodyBatches } from '../entities/bodyBatch';
import type { WeaponState } from '../entities/weapon';
import { Tank } from '../entities/tank';
import type { BattleContext, Combatant, ProjectileSpawn } from '../entities/types';
import { buildAlamein, buildBzura, buildCountryside, buildJordanow, buildKock, buildMlawa, buildMokra, buildOmaha, buildStalingrad, buildTomaszow, buildWarsaw, buildWesterplatte, buildWizna, MapLayout } from '../world/maps/index';
import { buildTarawa } from '../world/maps/tarawa';
import { World } from '../world/world';
import { knockBuildingDebris } from '../world/buildingDamage';
import { BreachSystem, equivalentKg, roomBlastDamage } from '../world/breach';
import type { Collider, RayHit } from '../world/collision';
import { SupplyCrate } from '../entities/crate';
import { NetSync } from './netSync';
import type { Room } from '../online/room';
import { GroundItem } from '../entities/groundItem';
import { takeOne, type Stack } from '../sim/items';
import { WheeledVehicle } from '../entities/vehicle';
import { findWheeled, spawnVehicles, WHEELED } from '../sim/vehicles';
import { isDeployTank, setBattleTanks, tankCooldownLeft, tanksToClear } from './tankDeploy';
import { ConvoyAI } from '../ai/convoyAI';
import { BZURA, WESTERPLATTE, Vec2 } from '../sim/terrain';
import { ScenarioDef, SpawnDef } from './scenarios';
import { barrage, EventDirector, eventsFor, raid, withAirSupport } from './events';
import { Builder } from '../world/builder';
import { buildingAsset, buildingIds } from '../world/models';
import { Cavalry } from './cavalry';
import type { Horse } from '../entities/horse';
import { LandingCraft } from '../entities/boat';
import { LandingDirector, loadingBoat } from './landing';
import { Fleet } from './fleet';
import { Crowd, IMPOSTOR_OFF, IMPOSTOR_ON } from '../entities/crowd';
import { awardBattleEnd, awardKill } from './coins';

/** Most craters a battle digs (ScenarioDef.craters). */
const CRATER_MAX = 450;

/** Men waiting in boats offshore who do not count against the landing side's force size (one wave). */
const WAVE_EXTRA = 12;

/** Dev check of the authored building kit: `?kit=1` in the page URL (docs/ASSET_PIPELINE.md). */
/** Dev check of the emplaced machine guns: `?hmg=1` places one of each near the first spawn. */
function hmgRequested(): boolean {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('hmg') === '1';
  } catch {
    return false;
  }
}

function kitRequested(): boolean {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('kit') === '1';
  } catch {
    return false;
  }
}

export interface KillEvent {
  time: number;
  text: string;
  player: boolean;
}

export interface DeployChoice {
  faction: Faction;
  cls: InfantryClass;
  /** Vehicle id for tank/aircraft modes. */
  vehicle?: string;
  airStart?: boolean;
  /** Chosen spawn point (scenario spawn id); undefined = best available. */
  spawnId?: string;
}

export interface SpawnState {
  def: SpawnDef;
  pos: Vector3;
}

export interface SpawnStatus {
  ok: boolean;
  reason: string;
}

const SQUAD_CLASSES = [
  InfantryClass.SquadLeader, InfantryClass.Rifleman, InfantryClass.MachineGunner, InfantryClass.Rifleman,
  InfantryClass.Medic, InfantryClass.Rifleman, InfantryClass.AntiTank, InfantryClass.Rifleman, InfantryClass.Sniper,
];

/** Bodies kept on the field; beyond this the oldest far from the player goes (a guard, rarely reached). */
const MAX_BODIES = 500;
/** Bodies beyond this distance from the camera are not drawn (a few pixels at most). */
const BODY_DRAW_DISTANCE = 150;
/** Bodies at rest nearer than this are drawn as their real figure; beyond it as part of a baked tile (see bodyBatch.ts). */
const BODY_FIGURE_DISTANCE = 14;
/** At most this many bodies are drawn as figures at once (the nearest; a heap of the fallen stays cheap). */
const BODY_FIGURES_MAX = 8;
/** The weapon beside a baked body is drawn up to this far. */
const BODY_WEAPON_DISTANCE = 25;
/** Bodies baked per level-of-detail pass (spreads the work after a big fight). */
const BAKES_PER_PASS = 6;


export class Battle implements BattleContext {
  readonly scenario: ScenarioDef;
  readonly world: World;
  readonly effects: Effects;
  readonly projectiles = new ProjectileSystem();
  readonly rng = new Rng(Date.now() & 0xffff);
  /** AI soldiers each side has spawned so far (picks the next one's class from SQUAD_CLASSES). */
  private aiFielded: Partial<Record<Faction, number>> = {};
  readonly mission: Mission;
  readonly layout: MapLayout;
  time = 0;
  soldiers: Soldier[] = [];
  tanks: Tank[] = [];
  aircraft: Aircraft[] = [];
  vehicles: WheeledVehicle[] = [];
  /** Landing craft afloat or on the beach (Omaha). */
  boats: LandingCraft[] = [];
  /** The boat waves of an assault landing (host only; ScenarioDef.landing). */
  landing: LandingDirector | null = null;
  /** The ships off an assault beach (ScenarioDef.landing.fleet; every machine). */
  fleet: Fleet | null = null;
  /** Defenders at the map's posts (MapLayout.posts) by post, for the battle scripts (the mortar crews). */
  readonly posts: { x: number; z: number; kind: 'rifle' | 'mortar'; men: Soldier[] }[] = [];
  /** Craters dug so far (ScenarioDef.craters), capped. */
  private readonly craters: { x: number; z: number; r: number }[] = [];
  readonly convoyAI = new Map<WheeledVehicle, ConvoyAI>();
  /** Polish riding horses at the spawns, their AI riders (cavalry.ts). */
  readonly cavalry: Cavalry;
  readonly soldierAI = new Map<Soldier, SoldierAI>();
  readonly squads: Squad[] = [];
  private squadCount: Record<number, number> = { [Faction.Poland]: 0, [Faction.Germany]: 0 };
  private lodTimer = 0;
  /** The fallen at rest, baked and drawn by 48 m tiles (see bodyBatch.ts). */
  readonly bodies: BodyBatches;
  /** Distant living soldiers drawn as instanced impostors (crowd.ts). */
  readonly crowd: Crowd;
  private readonly nearBodies: { s: Soldier; d: number }[] = [];
  /** Bodies taken out of the scene graph while they are not drawn, and where they go back. */
  private readonly bodyParents = new Map<Soldier, Object3D>();
  private squadTimer = 0;
  readonly tankAI = new Map<Tank, TankAI>();
  readonly planeAI = new Map<Aircraft, AircraftAI>();
  readonly kills: KillEvent[] = [];
  readonly radio: { time: number; from: string; text: string }[] = [];
  readonly debris: DebrisSystem;
  /** Shattered windows, breached walls and wrecked rooms (world/breach.ts). */
  readonly breach: BreachSystem;
  readonly grenades: GrenadeSystem;
  readonly aaGuns: AAGun[] = [];
  /** Crewed mounted weapons (heavy machine guns; see placeEmplaced). The index is the network id. */
  readonly emplaced: EmplacedGun[] = [];
  /** AI crews of the emplaced weapons. */
  readonly crews = new CrewDirector();
  /** The emplaced weapon the player serves as gunner (his soldier stays playerSoldier, exposed behind it). */
  playerGun: EmplacedGun | null = null;
  readonly runways: { id: string; faction: Faction; name: string; rw: Runway }[] = [];
  readonly spawns: SpawnState[] = [];
  readonly crates: SupplyCrate[] = [];
  /** Dropped items lying on the ground. */
  readonly groundItems: GroundItem[] = [];
  /** Enemy positions known to the player's side: time last seen and where. */
  readonly detected = new Map<Combatant, { t: number; pos: Vector3; reported: boolean }>();
  /** Air missions: objectives done, the player must still land at a friendly airfield. */
  awaitingLanding = false;
  landedAtBase = false;
  private radioTimer = 20;
  private detectTimer = 0;
  /** Player state */
  playerFaction: Faction = Faction.Poland;
  playerSoldier: Soldier | null = null;
  playerTank: Tank | null = null;
  playerAircraft: Aircraft | null = null;
  /** Wheeled vehicle the player sits in (the soldier stays playerSoldier, inVehicle). */
  playerVehicle: WheeledVehicle | null = null;
  playerSeat = -1;
  playerDeadAt = -1;
  lastDeploy: DeployChoice | null = null;
  hitMarker = 0;
  /** The last hit only struck armour (bullets, splinters on a tank): drawn grey. */
  hitArmour = false;
  hitText = '';
  hitTextTime = -99;
  stats = { kills: 0, deaths: 0, shots: 0 };
  private spawnTimer: Record<number, number> = { [Faction.Poland]: 0, [Faction.Germany]: 0 };
  private bombardTimer = 15;
  private engine: EngineHandle | null = null;
  private engineOwner: Combatant | null = null;
  private resultRecorded = false;
  private bomberRuns = 0;
  /** Bomb runs completed on the air map's target (for events). */
  get bombRuns(): number {
    return this.bomberRuns;
  }
  bombTargetPos: Vector3 | null = null;
  readonly events: EventDirector;
  /** Actions scheduled in battle time (paused with the game, unlike browser timers). */
  private readonly timers: { at: number; fn: () => void }[] = [];

  /** Runs fn after `seconds` of battle time. */
  later(seconds: number, fn: () => void): void {
    this.timers.push({ at: this.time + seconds, fn });
  }

  get realism() {
    return settings.realism;
  }

  /** AI density setting, fixed when the battle loads. */
  readonly density = aiDensity();

  /** Number of AI soldiers a side keeps in the field (scenario size x AI density). */
  forceSize(f: Faction): number {
    return Math.max(2, Math.round(this.scenario.infantry[f] * this.density));
  }

  /** Online play: replication with the other players (null offline). */
  readonly net: NetSync | null;
  /** Inside projectile/grenade simulation (their explosions are reproduced on every machine). */
  private simDepth = 0;

  get netClient(): boolean {
    return !!this.net && !this.net.host;
  }

  constructor(scenario: ScenarioDef, renderer: WebGLRenderer, room?: Room) {
    this.scenario = scenario;
    // which nation plays each team (US vs DE ...): names, uniforms and kit read it from here on
    setActiveNations(scenario.nations);
    setBattleTanks(scenario.deployTanks);
    this.world = new World(TERRAINS[scenario.map], scenario.atmosphere, renderer);
    this.effects = new Effects(this.world.scene);
    this.grenades = new GrenadeSystem(this.world.scene);
    this.debris = new DebrisSystem(this.world.scene, this.effects, this.world.heightAt, this.world.terrain.waterLevel);
    this.debris.rubble.col = this.world.col;
    this.breach = new BreachSystem(this.world.scene, this.world.col, this.debris.rubble, this.effects);
    this.bodies = new BodyBatches(this.world.scene);
    this.crowd = new Crowd(this.world.scene);
    this.layout = scenario.map === 'westerplatte' ? buildWesterplatte(this.world) : scenario.map === 'bzura' ? buildBzura(this.world)
      : scenario.map === 'warsaw' ? buildWarsaw(this.world) : scenario.map === 'kock' ? buildKock(this.world)
      : scenario.map === 'mokra' ? buildMokra(this.world)
      : scenario.map === 'wizna' ? buildWizna(this.world)
      : scenario.map === 'jordanow' ? buildJordanow(this.world)
      : scenario.map === 'mlawa' ? buildMlawa(this.world)
      : scenario.map === 'omaha' ? buildOmaha(this.world)
      : scenario.map === 'stalingrad' ? buildStalingrad(this.world)
      : scenario.map === 'tarawa' ? buildTarawa(this.world)
      : scenario.map === 'alamein' ? buildAlamein(this.world)
      : scenario.map === 'tomaszow' ? buildTomaszow(this.world) : buildCountryside(this.world);
    if (scenario.navArea && !this.world.nav) this.world.buildNav(2, 0.45, scenario.navArea);
    if (kitRequested()) this.placeKitRow();
    void loadEmplacedModels(EMPLACED.map((e) => e.model));
    // the map's machine-gun nests and anti-aircraft guns (infantry battles; the same order on every machine)
    if (scenario.mode === 'infantry') for (const e of this.layout.emplacements ?? []) this.placeEmplaced(e.spec, e.x, e.z, e.bearing);
    if (hmgRequested()) this.placeHmgRow();
    this.mission = new Mission({ attacker: scenario.attacker, timeLimitS: scenario.timeLimitS, tickets: { ...scenario.tickets }, sequential: true });
    for (const z of scenario.zones) this.mission.addCapture(z, opponent(scenario.attacker));
    if (scenario.mode === 'aircraft') {
      this.mission.addDestroy('bombers', 'Shoot down 4 bombers', Faction.Poland, 4);
      this.mission.addDestroy('town', 'Bomb the railway junction (3 bomb runs)', Faction.Germany, 3);
    }
    if (scenario.mode === 'tank') this.mission.addDestroy('armour', 'Knock out 4 enemy tanks', scenario.attacker, 4);
    for (const p of scenario.protect ?? []) this.mission.addProtect(p.id, p.label, p.side, p.maxLosses);
    this.setupSpawns();
    this.cavalry = new Cavalry(this);
    this.cavalry.init();
    this.net = room ? new NetSync(this, room) : null;
    if (scenario.landing?.fleet && scenario.mode === 'infantry') this.fleet = new Fleet(this, scenario.landing.fleet);
    // Online clients get soldiers, vehicles and events from the host.
    if (!this.netClient) {
      if (scenario.landing && scenario.mode === 'infantry') {
        this.landing = new LandingDirector(this, scenario.landing, this.fleet);
        this.landing.start();
      }
      this.populate();
      this.populateVehicles();
      this.stockBikes();
      this.cavalry.stock();
    }
    this.events = new EventDirector(this.netClient ? [] : withAirSupport(this, [...(scenario.baseEvents === false ? [] : eventsFor(this)), ...(scenario.extraEvents ?? [])]));
    const up = new Vector3(0, 0.4, 0);
    audio.setOccluder((l, src) => !this.world.col.lineOfSight(l, src.clone().add(up)));
  }

  // ------------------------------------------------------------------------------------------
  // BattleContext
  // ------------------------------------------------------------------------------------------
  /**
   * Everything that can be shot at. Gathered once a simulation step (hundreds of men scan it many times a step: a
   * generator walked every time cost more than the scans themselves); users still check `alive`.
   */
  combatants(): Iterable<Combatant> {
    // (rebuilt as well when a man, a vehicle or a boat came or went within the step)
    const n = this.soldiers.length + 1e3 * (this.boats.length + this.vehicles.length + this.tanks.length) + 1e6 * this.aircraft.length;
    if (this.combAt === this.time && this.combN === n) return this.combList;
    this.combAt = this.time;
    this.combN = n;
    const out = this.combList;
    out.length = 0;
    // the long dead are bodies, not combatants (every user skips them; this keeps the scans short)
    for (const s of this.soldiers) if (!s.inVehicle && (s.alive || s.deathTime < 2)) out.push(s);
    for (const t of this.tanks) out.push(t);
    for (const a of this.aircraft) out.push(a);
    for (const g of this.aaGuns) out.push(g);
    for (const v of this.vehicles) out.push(v);
    for (const bt of this.boats) if (bt.alive) out.push(bt);
    for (const h of this.cavalry.horses) if (h.alive) out.push(h);
    return out;
  }

  private readonly combList: Combatant[] = [];
  private combAt = -1;
  /** Simulation steps so far (the AI of distant men alternates by it). */
  private aiStep = 0;
  private combN = -1;

  fire(p: ProjectileSpawn): void {
    this.projectiles.fire(p);
    this.net?.onLocalFire(p);
    if (this.isPlayer(p.source)) this.stats.shots++;
  }

  throwGrenade(origin: Vector3, velocity: Vector3, spec: GrenadeSpec, source: Combatant): void {
    this.grenades.throw(origin, velocity, spec, source);
    this.net?.onLocalNade(origin, velocity, spec, source);
  }

  /** Damage is applied only by the machine that simulates the victim (always true offline). */
  ownsDamage(c: Combatant): boolean {
    return !this.net || this.net.owns(c);
  }

  explode(point: Vector3, explosiveKg: number, source: Combatant | null, opts?: { walls?: boolean }): void {
    if (this.simDepth === 0) this.net?.onBoom(point, explosiveKg);
    // a shell in the sea throws up a column of water, not earth and fire
    const wl = this.world.terrain.waterLevel;
    if (point.y < wl + 1.2 && this.world.col.heightAt(point.x, point.z) < wl - 0.4) this.effects.waterBurst(new Vector3(point.x, wl, point.z), explosiveKg);
    else this.effects.explosion(point, explosiveKg);
    audio.explosion(point, explosiveKg);
    // an artillery shell or a bomb by a house blows holes in the walls it reaches (a tank shell breaches the
    // wall it strikes on the way in: shellOnWall)
    if (opts?.walls) this.breach.blastWalls(point, explosiveKg);
    if (this.scenario.craters && explosiveKg >= 0.3) this.dig(point, explosiveKg);
    // roof tiles, bricks and plaster knocked off nearby houses
    knockBuildingDebris(this.world, this.debris.rubble, this.effects, point, explosiveKg);
    // windows within reach shatter; a burst in a room is confined by it (far deadlier to the men in it)
    // and wrecks its furniture
    this.breach.blastWindows(point, explosiveKg);
    const closure = explosiveKg > 0 && explosiveKg < 20 ? this.breach.closure(point) : 0;
    if (closure > 0.3) this.breach.wreckInterior(point, explosiveKg, closure);
    for (const g of this.emplaced) if (!g.remote) g.onBlast(point, explosiveKg, this);
    const seen = new Vector3(point.x, point.y + 0.3, point.z);
    for (const c of [...this.combatants()]) {
      if (!c.alive && c.kind !== 'tank') continue;
      const d = c.center.distanceTo(point);
      if (d >= 60 || !this.ownsDamage(c)) continue;
      let kg = explosiveKg;
      // a man in the same room (in its line of sight) takes the confined blast, handed over as the charge
      // that would do it in the open
      if (closure > 0 && c.kind === 'soldier' && this.world.col.lineOfSight(seen, c.center)) kg = equivalentKg(explosiveKg, d, roomBlastDamage(explosiveKg, d, closure));
      c.onBlast(point, kg, source, this);
    }
  }

  /**
   * A shell crater where a burst struck the ground (ScenarioDef.craters): a bowl dug in the height grid (the terrain
   * follows), a dark scorched pit and a cover point in it. At most CRATER_MAX; a burst in a crater already there only
   * blackens it. Runs on every machine (explosions are replayed on the clients), so the ground matches.
   */
  private dig(p: Vector3, kg: number): void {
    const w = this.world, g = w.col.heightAt(p.x, p.z);
    if (p.y - g > 1.8 || g < w.terrain.waterLevel - 1.2 || w.insideBuilding(p.x, p.z, 1.5)) return;
    // (the height grid is a few metres a cell: a smaller bowl would hardly show and give no cover)
    const r = Math.min(8, Math.max(4.8, 2.6 * Math.cbrt(kg)));
    const depth = Math.min(1.6, Math.max(0.75, 0.8 * Math.cbrt(kg)));
    const old = this.craters.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < c.r * 0.6);
    if (!old && this.craters.length < CRATER_MAX) {
      w.crater(p.x, p.z, r, depth);
      this.craters.push({ x: p.x, z: p.z, r });
      // a man lying in it on the side of the bluffs has the rim in front of him
      const cz = p.z - r * 0.25;
      w.cover.push({ x: p.x, y: w.col.heightAt(p.x, cz), z: cz, nx: 0, nz: 1, claimedBy: -1 });
    }
    const y = w.col.heightAt(p.x, p.z);
    this.effects.decals.scorch(new Vector3(p.x, y, p.z), new Vector3(0, 1, 0), r * 0.75, null, true);
  }

  breakGlass(c: Collider, point: Vector3, dir: Vector3): void {
    this.breach.breakWindow(c, point, dir);
  }

  shellOnWall(hit: RayHit, m: Munition, dir: Vector3, penetrated: boolean): Vector3 | null {
    return this.breach.shellOnWall(hit, m, dir, penetrated);
  }

  isPlayer(c: Combatant | null | undefined): boolean {
    return !!c && (c === this.playerSoldier || c === this.playerTank || c === this.playerAircraft);
  }

  reportHit(source: Combatant | null, victim: Combatant, feedback: string): void {
    if (!this.isPlayer(source) || victim.faction === this.playerFaction) return;
    this.hitMarker = 0.25;
    // a round that only struck a tank's armour: the same crosshair as a hit on a man, a metallic clink and
    // a 'Tank hit' note, so it is plain that the shot landed even though it did almost nothing
    this.hitArmour = false;
    if (feedback === 'Armour hit') {
      this.hitText = 'Tank hit';
      this.hitTextTime = this.time;
      audio.armourHit();
      audio.hitMarker();
      return;
    }
    if (feedback !== 'hit' && feedback !== 'kill') {
      this.hitText = feedback;
      this.hitTextTime = this.time;
    }
    audio.hitMarker();
  }

  reportKill(victim: Combatant, killer: Combatant | null, how: string): void {
    const kName = killer ? `${killer.name} (${sideName(killer.faction)})` : '';
    const text = killer && killer !== victim ? `${kName}  →  ${victim.name}  [${how}]` : `${victim.name} (${sideName(victim.faction)}) ${how}`;
    const playerInvolved = this.isPlayer(killer) || this.isPlayer(victim);
    this.kills.push({ time: this.time, text, player: playerInvolved });
    if (this.kills.length > 8) this.kills.shift();
    this.net?.onKill(text, victim, killer, how);
    if (victim.kind !== 'boat') this.mission.onLoss(victim.faction, victim.tag); // the men lost with a boat count, not the boat
    if (this.isPlayer(killer) && victim.faction !== this.playerFaction) {
      this.stats.kills++;
      profile.kills++;
      if (victim.kind === 'aircraft') profile.aircraftKills++;
      if (victim.kind === 'tank') profile.tankKills++;
      awardKill(this, victim.kind, how, this.mission.elapsed); // coins (src/game/coins.ts)
    }
    if (this.isPlayer(victim)) {
      const survived = victim.kind === 'aircraft' && (victim as Aircraft).crewSurvived;
      if (!survived) {
        this.stats.deaths++;
        profile.deaths++;
      }
      this.playerDeadAt = this.time;
      if (survived) this.say('You', (victim as Aircraft).state.ditched ? 'Ditched. Out of the cockpit before she sinks.' : 'Down in one piece. The aircraft is a write-off.');
    }
    saveProfile();
  }

  // ------------------------------------------------------------------------------------------
  // Spawning
  // ------------------------------------------------------------------------------------------
  /** ?kit=1: the authored buildings placed for checking (centre, yaw, floor level). */
  readonly kitRow: { id: string; x: number; z: number; yaw: number; floorY: number }[] = [];

  /**
   * Dev check (?kit=1): every loaded authored building in a row 30 m from the first spawn, 25 m apart,
   * fronts toward the spawn, on the flattest free side. It uses its own Builder after the map is built
   * (the map code stays untouched): the buildings' colliders, doorways and cover points join the world,
   * grass is cleared under them and the navigation grids are rebuilt so AI can path through the doors.
   * Floors sit at the highest terrain point under each footprint (+5 cm): no terrain shows inside and the
   * plinth and steps reach 0.6 m down.
   */
  private placeKitRow(): void {
    const ids = buildingIds();
    const sp = this.scenario.spawns[0];
    if (!ids.length || !sp) return;
    const w = this.world, col = w.col;
    const step = 25, span = (ids.length - 1) * step;
    let best = { ox: sp.x, oz: sp.z + 30, ax: 1, az: 0, score: Infinity };
    for (const [dx, dz, dist] of [[0, 1, 30], [0, -1, 30], [1, 0, 30], [-1, 0, 30], [0, 1, 50], [0, -1, 50], [1, 0, 50], [-1, 0, 50]]) {
      const ox = sp.x + dx * dist, oz = sp.z + dz * dist, ax = -dz, az = dx;
      let score = dist * 0.2;
      for (let i = 0; i < ids.length; i++) {
        const cx = ox + ax * (i * step - span / 2), cz = oz + az * (i * step - span / 2);
        const a = buildingAsset(ids[i]);
        const g0 = col.heightAt(cx, cz);
        if (a && col.overlapsFootprint(cx, cz, a.half.x + 1, a.half.z + 1, Math.atan2(dx, dz), g0 - 1, g0 + 12)) score += 60;
        let lo = Infinity, hi = -Infinity;
        for (let u = -8; u <= 8; u += 4) {
          for (let v = -8; v <= 8; v += 4) {
            const h = col.heightAt(cx + u, cz + v);
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
            if (w.nav && !w.nav.isFree(cx + u, cz + v)) score += 5;
            if (h < w.terrain.waterLevel + 0.5) score += 100;
          }
        }
        score += (hi - lo) * 10;
      }
      if (score < best.score) best = { ox, oz, ax, az, score };
    }
    const b = new Builder(w.scene, col, 1939);
    for (let i = 0; i < ids.length; i++) {
      const a = buildingAsset(ids[i]);
      if (!a) continue;
      const x = best.ox + best.ax * (i * step - span / 2), z = best.oz + best.az * (i * step - span / 2);
      const yaw = Math.atan2(sp.x - best.ox, sp.z - best.oz); // the building's front (+Z) faces the spawn
      const c = Math.cos(yaw), s = Math.sin(yaw);
      let g = -Infinity;
      for (let u = -1; u <= 1; u += 0.25) {
        for (let v = -1; v <= 1; v += 0.25) {
          const lx = u * a.half.x, lz = v * a.half.z;
          g = Math.max(g, col.heightAt(x + lx * c + lz * s, z - lx * s + lz * c));
        }
      }
      b.building(ids[i], x, z, yaw, g + 0.05);
      this.kitRow.push({ id: ids[i], x, z, yaw, floorY: g + 0.05 });
      // grass would grow through the floors: hand its weight to bare earth under the footprint
      const wf = w.weights;
      if (wf) {
        const t = w.terrain, cell = col.cell, r = Math.hypot(a.half.x, a.half.z) + cell;
        for (let j = Math.floor((z - r - t.minZ) / cell); j <= Math.ceil((z + r - t.minZ) / cell); j++) {
          for (let k = Math.floor((x - r - t.minX) / cell); k <= Math.ceil((x + r - t.minX) / cell); k++) {
            if (k < 0 || j < 0 || k >= col.cols || j >= col.rows) continue;
            const px = t.minX + k * cell - x, pz = t.minZ + j * cell - z;
            if (Math.abs(px * c - pz * s) > a.half.x + cell * 0.6 || Math.abs(px * s + pz * c) > a.half.z + cell * 0.6) continue;
            const o = (j * col.cols + k) * 8;
            wf.data[o + 4] = Math.min(255, wf.data[o + 4] + wf.data[o] + wf.data[o + 1] + wf.data[o + 2]);
            wf.data[o] = wf.data[o + 1] = wf.data[o + 2] = 0;
          }
        }
      }
    }
    b.finish();
    w.cover.push(...b.cover);
    w.doorways.push(...b.doorways);
    w.footprints.push(...b.footprints);
    const n = w.nav;
    if (n) w.buildNav(n.cell, 0.45, { minX: n.minX, maxX: n.minX + n.cols * n.cell, minZ: n.minZ, maxZ: n.minZ + n.rows * n.cell });
    if (w.navVehicle) w.buildVehicleNav(w.navVehicle.cell, 2.2);
    console.info('[kit]', this.kitRow.map((k) => `${k.id} @ ${k.x.toFixed(1)}, ${k.z.toFixed(1)} floor ${k.floorY.toFixed(2)}`).join('; '));
  }

  /** Builds spawn points from the scenario and places a supply crate at those that have one. */
  private setupSpawns(): void {
    for (const def of this.scenario.spawns) {
      const free = this.openGround(def.x, def.z);
      const pos = new Vector3(free.x, this.world.col.heightAt(free.x, free.z), free.z);
      this.spawns.push({ def, pos });
      if (!def.crate) continue;
      // The crate stands a few metres from the spawn on free, level ground.
      for (let k = 0; k < 8; k++) {
        const a = k * 0.785 + 0.4;
        const cx = pos.x + Math.cos(a) * 4, cz = pos.z + Math.sin(a) * 4;
        const ok = (this.world.nav ? this.world.nav.isFree(cx, cz) && this.world.nav.isFree(cx + 0.8, cz) && this.world.nav.isFree(cx - 0.8, cz) : true)
          && !this.world.insideBuilding(cx, cz, 0.5);
        if (!ok) continue;
        // Stencilled front (+Z local) faces the spawn point.
        const c = new SupplyCrate(def.faction, new Vector3(cx, this.world.col.heightAt(cx, cz), cz), Math.atan2(-Math.cos(a), -Math.sin(a)), def.name, this.world.col, def.kind === 'base' || def.kind === 'staging' || def.kind === 'airfield');
        this.crates.push(c);
        this.world.scene.add(c.root);
        break;
      }
    }
  }

  /**
   * The nearest walkable point to (x, z) in the open, not in a building and with room round it for the
   * soldiers scattered on spawning. Spawns are defined by coordinates in the scenarios while the maps' kit
   * buildings can change (a house can now stand where a spawn was), so they are placed here, not trusted.
   */
  private openGround(x: number, z: number): { x: number; z: number } {
    const w = this.world, nav = w.nav;
    const crowd = (px: number, pz: number): number => {
      let n = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (w.insideBuilding(px + i * 4, pz + j * 4, 0.4)) n++;
      return n;
    };
    const ok = (px: number, pz: number, maxCrowd: number): boolean =>
      (!nav || nav.isFree(px, pz)) && !w.insideBuilding(px, pz, 1.5) && crowd(px, pz) <= maxCrowd && w.heightAt(px, pz) > walkFloor(w.terrain, 0.3);
    const start = nav?.nearestFree(x, z, 14) ?? { x, z };
    if (ok(start.x, start.z, 2)) return start;
    for (const maxCrowd of [2, 4]) {
      for (let r = 2; r <= 40; r += 2) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          if (ok(px, pz, maxCrowd)) return { x: px, z: pz };
        }
      }
    }
    return start;
  }

  /** Current owner of a capture zone (Faction.None while neutral), or null if no such zone. */
  zoneOwner(id: string): Faction | null {
    const o = this.mission.captures.find((c) => c.zone?.def.id === id);
    return o?.zone ? o.zone.owner : null;
  }

  /** Whether a faction may spawn at a point now, and why not. */
  spawnStatus(sp: SpawnState, f: Faction): SpawnStatus {
    if (sp.def.faction !== f) return { ok: false, reason: 'Enemy position' };
    if (sp.def.zone) {
      const owner = this.zoneOwner(sp.def.zone);
      if (owner !== null && owner !== f) return { ok: false, reason: f === this.scenario.attacker ? 'Capture the position first' : 'Position lost' };
    }
    if (sp.def.kind !== 'base' && sp.def.kind !== 'airfield' && sp.def.kind !== 'boat') {
      for (const c of this.combatants()) {
        if (!c.alive || c.faction === f || c.kind === 'aircraft') continue;
        if (Math.hypot(c.center.x - sp.pos.x, c.center.z - sp.pos.z) < 30) return { ok: false, reason: 'Enemy nearby' };
      }
    }
    return { ok: true, reason: '' };
  }

  spawnsFor(f: Faction): SpawnState[] {
    return this.spawns.filter((s) => s.def.faction === f);
  }

  private spawnPoint(f: Faction, spawnId?: string, needVehicles = false): Vector3 {
    let base: { x: number; z: number } | null = null;
    const chosen = spawnId ? this.spawns.find((s) => s.def.id === spawnId) : undefined;
    if (chosen && this.spawnStatus(chosen, f).ok) base = chosen.pos;
    if (!base) {
      // AI reinforcements: forward positions are preferred over the main base.
      const open = this.spawnsFor(f).filter((s) => this.spawnStatus(s, f).ok && s.def.kind !== 'airfield' && s.def.kind !== 'boat' && (!needVehicles || !!s.def.vehicles));
      if (open.length) {
        const weights = open.map((s) => (s.def.kind === 'base' ? 1 : 2));
        let r = this.rng.next() * weights.reduce((a, b) => a + b, 0);
        let pick = open[0];
        for (let i = 0; i < open.length; i++) {
          r -= weights[i];
          if (r <= 0) {
            pick = open[i];
            break;
          }
        }
        base = pick.pos;
      }
    }
    if (!base) {
      const pts = this.layout.spawns[f];
      base = pts[this.rng.int(0, pts.length - 1)];
    }
    // Scatter round the spawn, but never into a building: enterable houses are walkable inside, and AI
    // soldiers cannot path out of their rooms on the 2 m navigation grid.
    let free = { x: base.x, z: base.z };
    for (let tries = 0; tries < 16; tries++) {
      const x = base.x + this.rng.range(-6, 6), z = base.z + this.rng.range(-6, 6);
      free = this.world.nav?.nearestFree(x, z, 10) ?? { x, z };
      if (!this.world.insideBuilding(free.x, free.z, 0.4)) break;
    }
    return new Vector3(free.x, this.world.col.heightAt(free.x, free.z), free.z);
  }

  private knownCache: { f: Faction; t: number; set: Map<Combatant, { pos: Vector3; age: number }> } | null = null;

  /**
   * Enemies a side knows about: those a friendly soldier or tank can see right now, those in the
   * player's line of sight, plus recent reports (binocular spotting, observer posts) at their last
   * known position. Used by the tactical map when realism shows only detected enemies.
   */
  knownEnemies(f: Faction): Map<Combatant, { pos: Vector3; age: number }> {
    if (this.knownCache && this.knownCache.f === f && this.time - this.knownCache.t < 0.5) return this.knownCache.set;
    const set = new Map<Combatant, { pos: Vector3; age: number }>();
    for (const [s, ai] of this.soldierAI) {
      if (s.alive && s.faction === f && ai.target?.alive && ai.targetVisible) set.set(ai.target, { pos: ai.target.center.clone(), age: 0 });
    }
    for (const [t, ai] of this.tankAI) {
      if (t.alive && t.faction === f && ai.target?.alive) set.set(ai.target, { pos: ai.target.center.clone(), age: 0 });
    }
    const me = this.playerSoldier?.alive && !this.playerSoldier.inVehicle ? this.playerSoldier.eye() : this.playerTank?.alive ? this.playerTank.center.clone().setY(this.playerTank.center.y + 1.5) : null;
    if (me) {
      for (const c of this.combatants()) {
        if (!c.alive || c.faction === f || c.kind === 'aircraft' || c.kind === 'horse' || set.has(c)) continue;
        const d = c.center.distanceTo(me);
        if (d < 400 && this.world.col.lineOfSight(me, c.center)) set.set(c, { pos: c.center.clone(), age: 0 });
      }
    }
    for (const [c, d] of this.detected) {
      const age = this.time - d.t;
      if (c.alive && c.faction !== f && age < 45 && !set.has(c)) set.set(c, { pos: d.pos, age });
    }
    this.knownCache = { f, t: this.time, set };
    return set;
  }

  /** Nearest live grenade within a radius (for AI to scatter from). */
  grenadeNear(pos: Vector3, radius: number): Vector3 | null {
    let best: Vector3 | null = null;
    let bd = radius;
    for (const g of this.grenades.active) {
      const d = g.pos.distanceTo(pos);
      if (d < bd) {
        bd = d;
        best = g.pos;
      }
    }
    return best;
  }

  private faceToward(from: Vector3, to: { x: number; z: number }): number {
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
  }

  spawnSoldier(f: Faction, cls: InfantryClass, at?: Vector3, spawnId?: string, look?: SoldierLook): Soldier {
    const names = profileOf(f).names;
    const s = new Soldier(f, cls, `${this.rng.pick(names)}`, look);
    const p = at ?? this.spawnPoint(f, spawnId);
    const target = this.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
    s.spawnAt(p.x, p.y, p.z, this.faceToward(p, target));
    this.world.scene.add(s.model.root);
    this.soldiers.push(s);
    return s;
  }

  /** An AI soldier: at `near`, into a boat's place, at his side's spawn; `post`: holding a defender's post. */
  spawnAISoldier(f: Faction, near?: Vector3, into?: LandingCraft, post?: { x: number; z: number }): Soldier {
    // every man a side has fielded so far, so reinforcements go round the whole squad mix (counting the living
    // instead gave every replacement the same class once a side was at strength: 18 men made them all snipers)
    const count = this.aiFielded[f] = (this.aiFielded[f] ?? -1) + 1;
    const cls = SQUAD_CLASSES[count % SQUAD_CLASSES.length];
    // an assault landing: most of the landing side's men come in by boat
    const L = this.scenario.landing;
    const place = into && into.freeSeat() >= 0
      ? { boat: into, seat: into.freeSeat() }
      : !near && this.landing && L && f === L.faction && this.rng.next() < L.aiShare ? this.landing.seatFor() : null;
    if (place) near = place.boat.toWorld(place.boat.seatPos[place.seat]);
    const s = this.spawnSoldier(f, cls, near);
    if (place) place.boat.board(s, place.seat);
    const ai = new SoldierAI(s, this.rng.range(0.35, 0.75));
    this.soldierAI.set(s, ai);
    if (post) {
      ai.post = { x: post.x, z: post.z };
      this.assignOrder(ai);
      return s;
    }
    const sq = this.squadFor(f, s.pos);
    sq.add(ai);
    s.squad = sq.id;
    this.assignOrder(ai);
    return s;
  }

  /** Joins the forming squad nearby, or starts a new one (at most 6 men). */
  private squadFor(f: Faction, pos: Vector3): Squad {
    for (const sq of this.squads) {
      if (sq.faction !== f || sq.state === 'regroup' || sq.members.length >= 6) continue;
      const lead = sq.leader;
      if (lead && lead.s.pos.distanceTo(pos) < 70) return sq;
    }
    // Reinforcements arriving one at a time fill up under-strength squads.
    let weakest: Squad | null = null;
    for (const sq of this.squads) {
      if (sq.faction !== f || sq.state === 'regroup' || sq.alive.length >= 4) continue;
      if (!weakest || sq.alive.length < weakest.alive.length) weakest = sq;
    }
    if (weakest && weakest.alive.length > 0) return weakest;
    const n = ++this.squadCount[f];
    const sq = new Squad(f, profileOf(f).squad(n));
    this.squads.push(sq);
    return sq;
  }

  private assignOrder(ai: SoldierAI): void {
    if (ai.post) {
      ai.order = { x: ai.post.x, z: ai.post.z, radius: 6, mode: 'defend' };
      return;
    }
    const zone = this.mission.activeCapture?.zone?.def;
    const attacking = ai.s.faction === this.scenario.attacker;
    const order = zone ? { x: zone.x, z: zone.z, radius: zone.radius, mode: attacking ? 'attack' as const : 'defend' as const } : null;
    if (ai.squad) {
      ai.squad.order = order;
      if (!ai.order && order) ai.order = { ...order, x: order.x + this.rng.range(-8, 8), z: order.z + this.rng.range(-8, 8) };
      return;
    }
    ai.order = order ? { ...order, x: order.x + this.rng.range(-8, 8), z: order.z + this.rng.range(-8, 8) } : null;
  }

  /**
   * Squads, regrouping and AI level of detail: soldiers far from the player think less often and
   * animate at a lower rate.
   */
  private updateSquads(dt: number): void {
    for (const sq of this.squads) sq.update(dt, this);
    this.squadTimer -= dt;
    if (this.squadTimer <= 0) {
      this.squadTimer = 2;
      for (let i = this.squads.length - 1; i >= 0; i--) {
        const sq = this.squads[i];
        if (!sq.alive.length) {
          this.squads.splice(i, 1);
          continue;
        }
        // A worn-down attacking squad falls back to the nearest open spawn and joins another squad.
        if (sq.alive.length <= 2 && !sq.rally && sq.order?.mode === 'attack') {
          const lead = sq.leader!;
          let best: SpawnState | null = null;
          for (const sp of this.spawnsFor(sq.faction)) {
            if (!this.spawnStatus(sp, sq.faction).ok) continue;
            if (!best || sp.pos.distanceTo(lead.s.pos) < best.pos.distanceTo(lead.s.pos)) best = sp;
          }
          if (best) sq.rally = { x: best.pos.x, z: best.pos.z };
        }
        if (sq.rally && sq.leader && Math.hypot(sq.leader.s.pos.x - sq.rally.x, sq.leader.s.pos.z - sq.rally.z) < 25) {
          const other = this.squads.find((o) => o !== sq && o.faction === sq.faction && o.alive.length >= 2 && o.alive.length + sq.alive.length <= 7 && o.state !== 'regroup');
          if (other) {
            for (const m of sq.alive) {
              other.add(m);
              m.s.squad = other.id;
            }
            sq.members.length = 0;
          } else sq.rally = null;
        }
      }
    }
    this.lodTimer -= dt;
    if (this.lodTimer <= 0) {
      this.lodTimer = 0.5;
      // Reverberation of the listener's surroundings.
      const L = audio.listenerPos;
      const up = this.world.col.raycast(L, new Vector3(0, 1, 0), 8, { opaqueOnly: true });
      audio.setSpace(up ? 'interior' : this.scenario.map === 'warsaw' ? 'urban' : this.world.terrain.forest(L.x, L.z) > 0.35 ? 'forest' : 'field');
      // detail by distance from the player, or from the camera while he is not deployed (the overview, a spectator)
      const pp = this.playerPosition() ?? audio.listenerPos;
      // the camera's facing: men behind it animate (and think) one step coarser
      const lf = audio.listenerFwd;
      for (const [s, ai] of this.soldierAI) {
        const dx = s.pos.x - pp.x, dz = s.pos.z - pp.z;
        const d = Math.hypot(dx, dz);
        // detail by distance: full within 60 m, then every 2nd, 4th and 8th frame of animation; a crowded beach
        // (Omaha: hundreds of men) stays cheap where they are a few pixels tall
        let lod = d < 60 ? 0 : d < 160 ? 1 : d < 350 ? 2 : 3;
        if (lod < 3 && d > 25 && dx * lf.x + dz * lf.z < 0) lod++;
        ai.lod = Math.min(2, d < 150 ? 0 : d < 400 ? 1 : 2);
        s.lod = lod;
        // Only soldiers close to the player cast shadows (beyond ~60 m they are a few pixels).
        if (s.alive) s.castShadows(d < 60);
      }
      // Mesh detail by distance from the camera (every soldier, players and puppets included).
      const cam = audio.listenerPos;
      let bakes = BAKES_PER_PASS;
      // the nearest few bodies at rest are drawn as their real figures, the rest from the baked tiles
      const near = this.nearBodies;
      near.length = 0;
      for (const s of this.soldiers) {
        if (s.alive || s.inVehicle || !s.bodyFrozen || s === this.playerSoldier) continue;
        const d = Math.hypot(s.pos.x - cam.x, s.pos.z - cam.z);
        if (d < BODY_FIGURE_DISTANCE) near.push({ s, d });
      }
      if (near.length > BODY_FIGURES_MAX) near.sort((a, b) => a.d - b.d).length = BODY_FIGURES_MAX;
      for (const s of this.soldiers) {
        if (s.isPlayer && s.alive) continue;
        const d = Math.hypot(s.pos.x - cam.x, s.pos.z - cam.z);
        if (!s.alive && !s.inVehicle && s !== this.playerSoldier) {
          // The fallen: a body at rest is drawn as part of its tile's baked mesh unless it is one of the
          // nearest few (its figure hidden, the weapon beside it kept while near); far bodies are not drawn
          // at all, and only the figures close by cast shadows (a baked body casts none).
          let batched = false;
          if (s.bodyFrozen && !near.some((n) => n.s === s)) {
            if (this.bodies.has(s)) batched = true;
            else if (bakes > 0) {
              bakes--;
              const g = s.bakedBody();
              if (g) {
                this.bodies.add(s, g, s.pos.x, s.pos.z);
                batched = true;
              }
            }
          } else if (this.bodies.has(s)) this.bodies.remove(s);
          s.showFigure(!batched);
          const root = s.model.root, shown = d < (batched ? BODY_WEAPON_DISTANCE : BODY_DRAW_DISTANCE);
          root.visible = shown;
          // a body at rest that is not drawn leaves the scene graph meanwhile: its hundred bones would otherwise
          // still have their matrices updated every frame (five hundred dead on Omaha: sixty thousand objects)
          if (s.bodyFrozen && !shown && root.parent) {
            this.bodyParents.set(s, root.parent);
            root.parent.remove(root);
          } else if (shown && !root.parent) {
            const parent = this.bodyParents.get(s);
            if (parent) parent.add(root);
            this.bodyParents.delete(s);
          }
          s.castShadows(!batched && d < BODY_FIGURE_DISTANCE * 1.5);
        } else if (this.bodies.has(s) || this.bodyParents.has(s)) {
          const parent = this.bodyParents.get(s);
          if (parent && !s.model.root.parent) parent.add(s.model.root);
          this.bodyParents.delete(s);
          // back on his feet (an online puppet that respawned) or the player's own body
          this.bodies.remove(s);
          s.showFigure(true);
          s.model.root.visible = true;
        }
        if (s.model instanceof RiggedSoldier && !s.isPlayer) s.model.setDetail(d < 25 ? 0 : d < 80 ? 1 : d < 150 ? 2 : 3);
        // far off: an instance of his side's impostor in his stance (one draw call for all of them)
        if (s.alive) this.crowd.set(s, this.crowd.has(s) ? d > IMPOSTOR_OFF : d > IMPOSTOR_ON);
      }
      for (const v of this.vehicles) v.setViewDistance(Math.hypot(v.pos.x - cam.x, v.pos.z - cam.z));
      for (const bt of this.boats) bt.setViewDistance(Math.hypot(bt.pos.x - cam.x, bt.pos.z - cam.z));
      for (const g of this.emplaced) g.setViewDistance(Math.hypot(g.pos.x - cam.x, g.pos.z - cam.z));
      // an aircraft whose span is under a pixel (a Ju 87 beyond ~11 km, in the haze) is not drawn: ~50 calls each
      for (const a of this.aircraft) if (a !== this.playerAircraft) a.model.visible = a.pos.distanceTo(cam) * 0.0012 < a.spec.wingSpan;
      this.bodies.update(cam, BODY_DRAW_DISTANCE);
      this.scavenge();
    }
  }

  private spawnTank(f: Faction, id: string, at: Vector3, yaw: number, ai: boolean, camo = 0): Tank {
    const t = new Tank(findTank(id), f, camo);
    t.place(at.x, at.z, yaw, this);
    t.autoRange = true;
    this.world.scene.add(t.model);
    this.tanks.push(t);
    t.tag = 'armour';
    if (ai) {
      const c = new TankAI(t);
      this.tankAI.set(t, c);
      const zone = this.mission.activeCapture?.zone?.def;
      if (zone) c.objective = { x: zone.x + this.rng.range(-20, 20), z: zone.z + this.rng.range(-20, 20) };
    }
    return t;
  }

  /** An AI tank brought in by a battle script (the Shermans landing at Omaha), sent to `objective`. */
  landAITank(f: Faction, id: string, x: number, z: number, yaw: number, objective: { x: number; z: number }, holdRadius = 15): Tank {
    const t = this.spawnTank(f, id, new Vector3(x, 0, z), yaw, true);
    const c = this.tankAI.get(t)!;
    c.objective = objective;
    c.holdRadius = holdRadius;
    t.tag = 'landing';
    return t;
  }

  /** A tank knocked out before the battle began (a burning wreck), placed by a battle script. */
  placeTankWreck(f: Faction, id: string, x: number, z: number, yaw: number, turretYaw = 0): Tank {
    const t = this.spawnTank(f, id, new Vector3(x, 0, z), yaw, false);
    t.tag = 'wreck';
    t.placeWreck(this, turretYaw);
    return t;
  }

  spawnAircraft(f: Faction, id: string, ai: boolean, role: 'fighter' | 'escort' | 'bomber', pos: Vector3, heading: number, speed: number): Aircraft {
    // AI aircraft wear the standard scheme; the player's uses the hangar choice.
    const a = new Aircraft(findAircraft(id), f, ai ? 0 : undefined);
    if (speed > 0) a.placeInAir(pos, heading, speed);
    else a.placeOnGround(new Vector3(pos.x, this.world.heightAt(pos.x, pos.z), pos.z), heading);
    a.debris = this.debris;
    this.world.scene.add(a.model);
    this.aircraft.push(a);
    if (ai) {
      const c = new AircraftAI(a, role);
      c.cruiseAlt = pos.y;
      this.planeAI.set(a, c);
    }
    return a;
  }

  private populate(): void {
    const sc = this.scenario;
    if (sc.mode === 'infantry') {
      // Gun crews are posted at their guns from the start (gunner and assistant), out of their side's numbers:
      // a gun far from the spawns (an AA gun at the junction) would otherwise stand idle for minutes.
      const posted = { [Faction.Poland]: 0, [Faction.Germany]: 0 } as Record<Faction, number>;
      if (sc.registeredFire) for (const g of this.emplaced) if (g.spec.side !== sc.attacker) g.layError = sc.registeredFire;
      let gi = 0;
      for (const g of this.emplaced) {
        const f = g.spec.side;
        // a long MG line (Omaha): the first guns get both men, the rest a gunner alone (the force goes round)
        for (const role of (gi++ < 14 ? ['gunner', 'loader'] : ['gunner']) as ('gunner' | 'loader')[]) {
          if (posted[f] >= this.forceSize(f) - 4) break;
          const s = this.spawnAISoldier(f, role === 'gunner' ? g.seatWorld() : g.loaderWorld());
          posted[f]++;
          if (g.man(s, role) && role === 'gunner') this.crews.adopt(g);
        }
      }
      // Defenders start in their positions (the map's posts first: trenches, pits), attackers at the assembly area.
      const def = opponent(sc.attacker);
      const posts = this.layout.posts ?? [];
      for (let k = 0; k < posts.length && posted[def] < this.forceSize(def) - 6; k++) {
        const pt = posts[k];
        const p = this.world.nav?.nearestFree(pt.x, pt.z, 4) ?? pt;
        const s = this.spawnAISoldier(def, new Vector3(p.x, this.world.col.heightAt(p.x, p.z), p.z), undefined, pt);
        this.posts.push({ ...pt, men: [s] });
        posted[def]++;
      }
      for (let i = posted[def]; i < this.forceSize(def); i++) {
        const z = sc.zones[i % sc.zones.length];
        const p = this.world.nav?.nearestFree(z.x + this.rng.range(-12, 12), z.z + this.rng.range(-12, 12), 12);
        this.spawnAISoldier(def, p ? new Vector3(p.x, this.world.col.heightAt(p.x, p.z), p.z) : undefined);
      }
      // (an attacker coming from the ships is all in the first wave's boats already: LandingDirector.start)
      if (!this.landing?.fromShips || this.landing.faction !== sc.attacker) for (let i = posted[sc.attacker]; i < this.forceSize(sc.attacker); i++) this.spawnAISoldier(sc.attacker);
      // Armour supporting an infantry mission
      for (const [f, ids] of Object.entries(sc.extraTanks ?? {})) {
        const fac = Number(f) as Faction;
        const base = sc.spawns.find((x) => x.faction === fac && x.kind === 'base') ?? this.layout.spawns[fac][0];
        const zone = this.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
        ids.forEach((id, i) => {
          const p = new Vector3(base.x + (i - (ids.length - 1) / 2) * 16, 0, base.z + (i % 2) * 14);
          const t = this.spawnTank(fac, id, p, this.faceToward(p, zone), true);
          t.tag = 'armour';
        });
      }
    } else if (sc.mode === 'tank') {
      const plBase = this.layout.spawns[Faction.Poland][0];
      const deBase = this.scenario.zones[1];
      const plTanks = ['7tp', '7tp', 'vickers_e', 'tks'];
      plTanks.forEach((id, i) => this.spawnTank(Faction.Poland, id, new Vector3(plBase.x - 30 + i * 20, 0, plBase.z + 40), Math.PI, true));
      const deTanks = ['pz2c', 'pz4c', 'pz1b', 'pz3e'];
      deTanks.forEach((id, i) => {
        const t = this.spawnTank(Faction.Germany, id, new Vector3(deBase.x - 60 + i * 40, 0, deBase.z - 80 + (i % 2) * 30), 0, true);
        const c = this.tankAI.get(t)!;
        c.objective = { x: t.pos.x, z: t.pos.z };
      });
      for (const f of [Faction.Poland, Faction.Germany]) for (let i = 0; i < this.forceSize(f); i++) this.spawnAISoldier(f);
    } else {
      this.populateAir();
    }
  }

  private populateAir(): void {
    const C = COUNTRYSIDE;
    const h = (x: number, z: number): number => this.world.heightAt(x, z);
    const plRw: Runway = { x: C.airfield.x, z: C.airfield.z, y: h(C.airfield.x, C.airfield.z), headingDeg: 270, length: C.runwayLength };
    const plMain: Runway = { x: C.airbase.x, z: C.airbase.z, y: h(C.airbase.x, C.airbase.z), headingDeg: 270, length: 1500 };
    const deRw: Runway = { x: C.germanAirfield.x, z: C.germanAirfield.z, y: h(C.germanAirfield.x, C.germanAirfield.z), headingDeg: 90, length: 1500 };
    this.runways.push({ id: 'pl_forward', faction: Faction.Poland, name: 'Forward airfield', rw: plRw }, { id: 'pl_main', faction: Faction.Poland, name: 'Main air base', rw: plMain },
      { id: 'de_field', faction: Faction.Germany, name: 'Luftwaffe airfield', rw: deRw });
    const E = C.bomberEntry;
    const town = C.town;
    const target = new Vector3(town.x, h(town.x, town.z), town.z);
    this.bombTargetPos = target;
    const heading = (Math.atan2(town.x - E.x, -(town.z - E.z)) * 180) / Math.PI;
    const leaderPos = new Vector3(E.x, 2600, E.z);
    const bombers = ['he111p2', 'he111p2', 'do17z', 'he111p2', 'do17z'];
    let leader: Aircraft | null = null;
    bombers.forEach((id, i) => {
      const offset = new Vector3((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 60, 0, Math.ceil(i / 2) * 70);
      const a = this.spawnAircraft(Faction.Germany, id, true, 'bomber', leaderPos.clone().add(offset), heading, 95);
      a.tag = 'bombers';
      const ai = this.planeAI.get(a)!;
      ai.bombTarget = target;
      ai.cruiseAlt = 2600;
      ai.home = deRw;
      if (leader) {
        ai.leader = leader;
        ai.formation.copy(offset);
      } else leader = a;
      ai.onBombRun = () => {
        this.bomberRuns++;
        this.mission.onLoss(Faction.Poland, 'town');
        this.kills.push({ time: this.time, text: `${a.name} released bombs over the target`, player: false });
        if (this.playerFaction === Faction.Poland) this.say('Ground observer', `Bombs falling on the railway junction! (${this.bomberRuns}/3)`);
      };
    });
    for (let i = 0; i < 3; i++) {
      const off = new Vector3(-150 + i * 150, 500, 250);
      const a = this.spawnAircraft(Faction.Germany, 'bf109e1', true, 'escort', leaderPos.clone().add(off), heading, 110);
      const ai = this.planeAI.get(a)!;
      ai.leader = leader;
      ai.formation.copy(off);
      ai.cruiseAlt = 3100;
      ai.home = deRw;
    }
    // Polish flight parked on the forward strip; it scrambles when the observers report the raid.
    const fx = C.airfield.x + C.runwayLength / 2 - 140;
    ['pzl_p11c', 'pzl_p11c', 'pzl_p7a'].forEach((id, i) => {
      const a = this.spawnAircraft(Faction.Poland, id, true, 'fighter', new Vector3(fx + 40 + i * 35, 0, C.airfield.z + (i % 2 ? 22 : -22)), 270, 0);
      const ai = this.planeAI.get(a)!;
      ai.phase = 'parked';
      ai.holdUntil = 35 + i * 12;
      ai.home = plRw;
      ai.cruiseAlt = 2400;
      ai.route = [new Vector3(-2000, 2400, 0), new Vector3(-8000, 2600, -1000)];
    });
    // Ju 87s parked at the German airfield: ground targets for a strafing pass.
    for (let i = 0; i < 4; i++) {
      const a = this.spawnAircraft(Faction.Germany, 'ju87b1', false, 'fighter', new Vector3(C.germanAirfield.x - 300 + i * 45, 0, C.germanAirfield.z + 90), 0, 0);
      a.tag = 'parked';
    }
    // Anti-aircraft positions: west of the front German, east of it Polish.
    for (const p of C.aaSites) {
      const g = new AAGun(p.x < 0 ? Faction.Germany : Faction.Poland, new Vector3(p.x, h(p.x, p.z), p.z));
      this.aaGuns.push(g);
      this.world.scene.add(g.model);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Emplaced weapons (heavy machine guns; anti-aircraft guns can use the same system)
  // ------------------------------------------------------------------------------------------
  /**
   * Places a crewed weapon: spec id (src/sim/emplaced.ts: 'ckm_wz30', 'ckm_wz08', 'mg34_lafette'), ground
   * position, and the facing as a compass bearing of the line of fire in degrees (0 = north = -Z, 90 = east
   * = +X). Idle guns are manned by friendly AI nearby; the player can man any gun. Place guns while the
   * map is built (same order on every machine: the index is the network id).
   */
  placeEmplaced(specId: string, x: number, z: number, yawDeg: number): EmplacedGun {
    const spec = findEmplaced(specId);
    const y = this.world.col.groundAt(x, z, this.world.col.heightAt(x, z) + 1.5);
    const g = new EmplacedGun(spec, new Vector3(x, y, z), -yawDeg * Math.PI / 180);
    g.netIndex = this.emplaced.length;
    this.emplaced.push(g);
    this.world.scene.add(g.root);
    // the receiver and jacket stop bullets (metal), but do not block sight
    const fw = g.boreDir();
    const c = g.pivot().addScaledVector(fw, spec.muzzleForward * 0.3);
    g.collider = this.world.col.addBox(c.x, c.y, c.z, 0.08, 0.09, spec.muzzleForward * 0.42, g.facing, 'steel', false, false);
    return g;
  }

  /** The player takes the gun (as gunner). */
  manEmplaced(g: EmplacedGun): boolean {
    const s = this.playerSoldier;
    if (!s || !s.alive || s.inVehicle || g.remote || g.destroyed) return false;
    // an AI gunner makes room for the player and becomes his assistant if there is none
    const ai = g.gunner;
    if (ai && ai !== s) {
      if (ai.faction !== s.faction || !this.soldierAI.has(ai)) return false;
      // (an assistant already there stays the assistant: he must not move up to the gun meanwhile)
      const ld = g.loader;
      g.loader = null;
      g.unman(ai, this);
      if (ld && ld.alive) g.loader = ld;
      else g.man(ai, 'loader');
    }
    if (!g.man(s, 'gunner')) return false;
    this.playerGun = g;
    return true;
  }

  /** The player leaves the gun he serves. */
  leaveEmplaced(): void {
    const g = this.playerGun;
    const s = this.playerSoldier;
    this.playerGun = null;
    if (g && s && g.gunner === s) {
      g.unman(s, this);
      // his assistant (AI) takes the gun again
      const l = g.gunner;
      if (l && l !== s && this.soldierAI.has(l) && !this.crews.ai.has(g)) this.crews.adopt(g);
    }
  }

  /** ?hmg=1: one of each heavy machine gun 12-20 m in front of the first spawn, facing the objective. */
  private placeHmgRow(): void {
    const sp = this.scenario.spawns[0];
    if (!sp) return;
    const tgt = this.scenario.zones[0] ?? { x: 0, z: 0 };
    const dx = tgt.x - sp.x, dz = tgt.z - sp.z;
    const d = Math.hypot(dx, dz) || 1;
    const fx = dx / d, fz = dz / d;
    const bearing = (Math.atan2(fx, -fz) * 180) / Math.PI;
    EMPLACED.forEach((e, i) => {
      const off = (i - (EMPLACED.length - 1) / 2) * 6;
      const x = sp.x + fx * 14 - fz * off, z = sp.z + fz * 14 + fx * off;
      const free = this.world.nav?.nearestFree(x, z, 4) ?? { x, z };
      this.placeEmplaced(e.id, free.x, free.z, bearing);
    });
    console.info('[hmg]', this.emplaced.map((g) => `${g.spec.id} @ ${g.pos.x.toFixed(1)}, ${g.pos.z.toFixed(1)}`).join('; '));
  }

  // ------------------------------------------------------------------------------------------
  // Wheeled vehicles
  // ------------------------------------------------------------------------------------------
  /** Nearest spot near (x, z) where a vehicle of this size fits. */
  private bikeCheckT = 10;

  /**
   * Time to fun: every spawn point keeps two motorcycles ready (a fast solo machine and a sidecar
   * combination of its side), facing the front, so a player can spawn, jump on and ride to the fight.
   * A bike taken or wrecked is replaced within 10 seconds. Deliberately generous, not a historical
   * allocation (the owner's choice).
   */
  private stockBikes(): void {
    this.clearBikeWrecks();
    const bikes = this.vehicles.filter((v) => v.alive && v.spec.kind === 'motorcycle');
    if (bikes.length > this.spawns.length * 2 + 12) return;
    const front = this.scenario.zones[0];
    for (const s of this.spawns) {
      if (s.def.kind === 'airfield') continue;
      const f = s.def.faction;
      // the 1939 motorcycles belong to Poland and Germany; other nations get theirs with their vehicles
      if (!kit1939(f)) continue;
      const ready = bikes.filter((v) => v.faction === f && !v.seats.some((x) => x) && Math.hypot(v.pos.x - s.pos.x, v.pos.z - s.pos.z) < 30).length;
      if (ready >= 2) continue;
      const ids = f === Faction.Poland ? ['sokol600', 'sokol1000'] : ['dkwnz350', 'bmwr12'];
      const to = front ? { x: front.x - s.pos.x, z: front.z - s.pos.z } : { x: 1, z: 0 };
      const yaw = Math.atan2(-to.x, -to.z);
      for (let i = ready; i < 2; i++) {
        const p = this.bikeSpot(s.pos.x, s.pos.z, i);
        if (p) bikes.push(this.spawnVehicle(f, ids[i % 2], p.x, p.z, yaw));
      }
    }
  }

  /**
   * A spawn under fire collects wrecked bikes (each replaced within 10 s), a dozen after a long battle, each
   * drawn and hit-tested like a whole vehicle. A wreck there is cleared two minutes after it was destroyed,
   * when no player (here or online) is within 150 m to see it go.
   */
  private clearBikeWrecks(): void {
    const L = audio.listenerPos;
    const watched = (x: number, z: number): boolean => Math.hypot(x - L.x, z - L.z) < 150
      || this.soldiers.some((s) => s.alive && (s.remote || s.isPlayer) && Math.hypot(s.pos.x - x, s.pos.z - z) < 150);
    for (const v of [...this.vehicles]) {
      if (v.alive || v.spec.kind !== 'motorcycle' || v.destroyedAt < 0 || this.time - v.destroyedAt < 120) continue;
      if (!this.spawns.some((s) => Math.hypot(v.pos.x - s.pos.x, v.pos.z - s.pos.z) < 30)) continue;
      if (watched(v.pos.x, v.pos.z)) continue;
      this.removeVehicle(v);
    }
  }

  /** Open ground 6-14 m from a spawn: walkable, not in a building, clear of colliders and other vehicles. */
  private bikeSpot(x: number, z: number, n: number): { x: number; z: number } | null {
    const w = this.world;
    for (let r = 6; r <= 14; r += 2) {
      for (let k = 0; k < 12; k++) {
        const a = ((k + n * 6) / 12) * Math.PI * 2 + r * 0.3;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (w.nav && !w.nav.isFree(px, pz)) continue;
        if (w.insideBuilding(px, pz, 1.5) || w.heightAt(px, pz) < w.terrain.waterLevel + 0.3) continue;
        const g = w.col.heightAt(px, pz);
        if (w.col.overlapsFootprint(px, pz, 0.6, 1.3, a, g + 0.3, g + 1.4, true)) continue;
        if (this.vehicles.some((v) => Math.hypot(v.pos.x - px, v.pos.z - pz) < 3.5)) continue; // wrecks too
        return { x: px, z: pz };
      }
    }
    return null;
  }

  private vehicleSpot(x: number, z: number, w: number, l: number, yaw: number): { x: number; z: number } {
    const col = this.world.col;
    for (let r = 0; r < 40; r += 3) {
      for (let k = 0; k < (r === 0 ? 1 : 8); k++) {
        const px = x + Math.cos(k * 0.785) * r, pz = z + Math.sin(k * 0.785) * r;
        const y = col.heightAt(px, pz);
        if (y < this.world.terrain.waterLevel + 0.2) continue;
        if (!col.overlapsFootprint(px, pz, w / 2 + 0.3, l / 2 + 0.3, yaw, y + 0.3, y + 2.5, true)) return { x: px, z: pz };
      }
    }
    return { x, z };
  }

  spawnVehicle(f: Faction, id: string, x: number, z: number, yaw: number, crew = false): WheeledVehicle {
    const v = new WheeledVehicle(findWheeled(id), f);
    const p = this.vehicleSpot(x, z, v.spec.width, v.spec.length, yaw);
    v.place(p.x, p.z, yaw, this);
    if (crew) v.seats[v.driverSeat] = true;
    v.showFigures(true);
    this.world.scene.add(v.model);
    this.vehicles.push(v);
    return v;
  }

  /** A column of AI-driven vehicles along a route; the troops in the back dismount when it halts. */
  private convoy(f: Faction, ids: string[], route: Vec2[], cargo: number, kmh: number): void {
    const a = route[0], b = route[1];
    const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    let leader: WheeledVehicle | null = null;
    ids.forEach((id, i) => {
      const v = this.spawnVehicle(f, id, a.x - dx * i * 22, a.z - dz * i * 22, yaw, true);
      v.drive.engineOn = true;
      v.cargo = v.spec.cargoSeats > 0 ? cargo : 0;
      if (v.spec.seats.length > 1 && v.spec.kind !== 'truck') v.seats[1] = true;
      const ai = new ConvoyAI(v, route, leader, kmh, (veh) => this.dismount(veh));
      this.convoyAI.set(v, ai);
      leader = v;
    });
  }

  /** Troops get out of a halted truck and join the fight. */
  private dismount(v: WheeledVehicle): void {
    const n = Math.min(v.cargo, 10);
    v.cargo = 0;
    const back = v.forward().multiplyScalar(-(v.spec.length / 2 + 1.5));
    for (let i = 0; i < n; i++) {
      const p = v.pos.clone().add(back).add(new Vector3(this.rng.range(-3, 3), 0, this.rng.range(-3, 3)));
      const free = this.world.nav?.nearestFree(p.x, p.z, 8) ?? { x: p.x, z: p.z };
      // on what the lorry stands on (a bridge deck: not the riverbed under it)
      this.spawnAISoldier(v.faction, new Vector3(free.x, this.world.col.groundAt(free.x, free.z, v.pos.y + 1.5), free.z));
    }
    if (v.faction === this.playerFaction) this.say('Driver', `${v.spec.name}: troops dismounted.`);
  }

  private populateVehicles(): void {
    const sc = this.scenario;
    const PL = Faction.Poland, DE = Faction.Germany;
    if (sc.motorPool || sc.convoys) {
      for (const v of sc.motorPool ?? []) this.spawnVehicle(v.faction, v.id, v.x, v.z, v.yaw);
      for (const c of sc.convoys ?? []) {
        const before = this.vehicles.length;
        this.convoy(c.faction, c.ids, c.route, c.cargo, c.kmh);
        if (c.tag) for (const v of this.vehicles.slice(before)) if (v.spec.kind === 'truck') v.tag = c.tag;
      }
      return;
    }
    if (sc.map === 'warsaw') {
      this.spawnVehicle(PL, 'pf621', 600, -30, Math.PI / 2);
      this.spawnVehicle(PL, 'pf508', 580, -95, Math.PI / 2);
      this.spawnVehicle(DE, 'opelblitz', -640, 200, -Math.PI / 2);
      this.spawnVehicle(DE, 'bmwr12', -620, 110, -Math.PI / 2);
      return;
    }
    if (sc.map === 'westerplatte') {
      const W = WESTERPLATTE;
      this.spawnVehicle(PL, 'pf621', W.polishBase.x + 14, W.polishBase.z + 10, 0.4);
      this.spawnVehicle(DE, 'opelblitz', W.germanBase.x - 15, W.germanBase.z + 12, Math.PI / 2 + 0.2);
      this.spawnVehicle(DE, 'opelblitz', W.germanBase.x + 8, W.germanBase.z + 16, Math.PI / 2 - 0.1);
      this.spawnVehicle(DE, 'bmwr12', W.germanBase.x - 14, W.germanBase.z - 10, Math.PI / 2);
      this.spawnVehicle(DE, 'horch901', W.germanBase.x + 18, W.germanBase.z + 8, Math.PI / 2);
    } else if (sc.map === 'bzura') {
      const B = BZURA;
      // Motor pools
      this.spawnVehicle(PL, 'pf621', B.polishBase.x + 30, B.polishBase.z - 10, Math.PI);
      this.spawnVehicle(PL, 'pf508', B.polishBase.x - 20, B.polishBase.z + 6, Math.PI);
      this.spawnVehicle(PL, 'sokol1000', B.polishBase.x - 32, B.polishBase.z + 2, Math.PI);
      this.spawnVehicle(DE, 'opelblitz', B.germanBase.x + 30, B.germanBase.z + 14, 0);
      this.spawnVehicle(DE, 'horch901', B.germanBase.x - 18, B.germanBase.z + 10, 0);
      this.spawnVehicle(DE, 'bmwr12', B.germanBase.x - 30, B.germanBase.z + 4, 0);
      if (sc.mode !== 'aircraft') {
        // German reinforcements come up the east road to the village; Polish infantry is trucked forward.
        this.convoy(DE, ['bmwr12', 'opelblitz', 'opelblitz'], [{ x: 1150, z: 420 }, { x: 900, z: 400 }, { x: 600, z: 380 }, { x: 300, z: 325 }, { x: 170, z: 290 }], 6, 32);
        this.convoy(PL, ['pf621', 'pf621'], [{ x: -60, z: -1150 }, { x: -52, z: -900 }, { x: -44, z: -680 }], 6, 28);
      }
    } else if (sc.map === 'countryside') {
      const C = COUNTRYSIDE;
      // Motor pools at the airfields
      this.spawnVehicle(PL, 'pf621', C.airfield.x + 200, C.airfield.z - 120, 0);
      this.spawnVehicle(PL, 'pf508', C.airfield.x + 230, C.airfield.z - 118, 0);
      this.spawnVehicle(PL, 'sokol1000', C.airfield.x + 250, C.airfield.z - 116, 0);
      this.spawnVehicle(PL, 'pf621', C.airbase.x + 260, C.airbase.z - 150, 0);
      this.spawnVehicle(DE, 'opelblitz', C.germanAirfield.x - 200, C.germanAirfield.z + 150, Math.PI);
      this.spawnVehicle(DE, 'horch901', C.germanAirfield.x - 230, C.germanAirfield.z + 148, Math.PI);
      this.spawnVehicle(DE, 'bmwr12', C.germanAirfield.x - 250, C.germanAirfield.z + 146, Math.PI);
      // The German supply column halted on the road west of the front: crewed trucks, a ground target.
      const col = C.germanColumn;
      for (let i = 0; i < col.length - 1; i++) {
        const a = col[i], c = col[i + 1];
        const yaw = Math.atan2(-(c.x - a.x), -(c.z - a.z));
        for (let t = 0.15; t < 0.9; t += 0.35) {
          const v = this.spawnVehicle(DE, i % 2 ? 'opelblitz' : t < 0.3 ? 'horch901' : 'opelblitz', a.x + (c.x - a.x) * t, a.z + (c.z - a.z) * t, yaw, true);
          v.tag = 'column';
        }
      }
    }
  }

  /**
   * Scripted air raid: a flight of aircraft arrives from the attacker's side, bombs a point and flies
   * off; the aircraft are removed once well clear of the map.
   */
  airRaid(f: Faction, id: string, count: number, target: Vector3, alt: number): void {
    // Approach from the far side of the map as before, but the bearing, flight size, altitude, aim
    // point (drawn from the enemy actually fighting near the target) and stick are random each time.
    const t = this.world.terrain;
    const heading = target.z < (t.minZ + t.maxZ) / 2 + 3000 ? 0 : 180;
    raid(this, f, id, count, target, alt, heading, 70, { warn: false });
  }

  /** Radio / HUD message. */
  say(from: string, text: string): void {
    if (from !== 'You') this.net?.onSay(from, text);
    if (from !== 'You') audio.radio();
    this.radio.push({ time: this.time, from, text });
    if (this.radio.length > 6) this.radio.shift();
  }

  /** Friendly runway nearest to a point. */
  homeRunway(f: Faction, near: Vector3): Runway | null {
    let best: Runway | null = null;
    let bd = Infinity;
    for (const r of this.runways) {
      if (r.faction !== f) continue;
      const d = Math.hypot(r.rw.x - near.x, r.rw.z - near.z);
      if (d < bd) {
        bd = d;
        best = r.rw;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------------------------------
  // Player deployment
  // ------------------------------------------------------------------------------------------
  deploy(choice: DeployChoice): void {
    this.lastDeploy = choice;
    this.net?.onDeploy();
    this.playerFaction = choice.faction;
    this.playerDeadAt = -1;
    this.playerSoldier = null;
    this.releasePlayerTank();
    this.playerTank = null;
    this.playerAircraft = null;
    this.playerVehicle = null;
    this.playerSeat = -1;
    const sc = this.scenario;
    if (sc.mode === 'aircraft') {
      const id = choice.vehicle ?? (choice.faction === Faction.Poland ? 'pzl_p11c' : 'bf109e1');
      const rw = (this.runways.find((r) => r.id === choice.spawnId && r.faction === choice.faction) ?? this.runways.find((r) => r.faction === choice.faction)!).rw;
      const hd = (rw.headingDeg * Math.PI) / 180;
      const dir = new Vector3(Math.sin(hd), 0, -Math.cos(hd));
      let a: Aircraft;
      if (choice.airStart) {
        const p = new Vector3(rw.x, rw.y + 1800, rw.z).addScaledVector(dir, 2500);
        a = this.spawnAircraft(choice.faction, id, false, 'fighter', p, rw.headingDeg, 85);
        a.controls.engineOn = true;
        a.controls.throttle = 0.8;
      } else {
        // Lined up at the start of the strip, engine cold.
        const p = new Vector3(rw.x, 0, rw.z).addScaledVector(dir, -rw.length / 2 + 60);
        a = this.spawnAircraft(choice.faction, id, false, 'fighter', p, rw.headingDeg, 0);
        a.controls.engineOn = false;
        a.controls.throttle = 0;
        a.controls.brakes = 1;
        this.say('Ground crew', 'Chocks away. Press I to start the engine, then open the throttle.');
      }
      const lo = customization.aircraftLoadout?.[id];
      if (lo) a.applyLoadout(lo.fuel, lo.bombs);
      a.playerSeat = 0;
      a.name = `${profile.callsign} (${a.spec.name})`;
      this.playerAircraft = a;
      if (!profile.aircraftFlown.includes(a.spec.id)) profile.aircraftFlown.push(a.spec.id);
      this.startEngine('aircraft');
      return;
    }
    if (sc.mode === 'tank' && choice.vehicle) {
      const p = this.spawnPoint(choice.faction, choice.spawnId);
      const target = this.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
      const t = this.spawnTank(choice.faction, choice.vehicle, p, this.faceToward(p, target), false, customization.tankCamo[choice.vehicle] ?? 0);
      t.applyAmmoMix(customization.tankAmmo?.[choice.vehicle] ?? 0);
      t.playerControlled = true;
      t.name = `${profile.callsign} (${t.spec.name})`;
      t.autoRange = settings.realismOptions.autoRange;
      this.playerTank = t;
      this.startEngine('tank');
      return;
    }
    const s = this.spawnSoldier(choice.faction, choice.cls, undefined, choice.spawnId, structuredClone(customization.soldier[choice.faction] ?? undefined));
    s.isPlayer = true;
    // Preferred weapon from the customisation screen, if this class may carry it.
    const pref = customization.weapons?.[`${choice.faction}:${choice.cls}`];
    if (pref && crateOptions(choice.faction, choice.cls).primary.includes(pref) && pref !== s.weapon.spec.id) {
      s.equip({ ...s.currentEquipment(), primary: pref, ammo: findWeapon(pref).munition });
    }
    s.name = profile.callsign;
    this.playerSoldier = s;
    // AI of the same faction near the player form a squad led by a player squad leader.
    if (choice.cls === InfantryClass.SquadLeader) {
      let n = 0;
      for (const [o, ai] of this.soldierAI) if (o.faction === s.faction && o.alive && n < 5 && o.pos.distanceTo(s.pos) < 60) {
        ai.leader = s;
        ai.playerLed = true;
        n++;
      }
    }
    this.stopEngine();
    // A boat spawn of an assault landing: into the landing craft loading in that lane
    const spd = this.spawns.find((x) => x.def.id === choice.spawnId);
    if (sc.mode === 'infantry' && spd?.def.kind === 'boat' && spd.def.lane) this.boardLanding(s, spd.def.lane);
    // Transport from the spawn point's motor pool: the soldier starts at the wheel (or on the saddle).
    if (sc.mode === 'infantry' && choice.vehicle && WHEELED.some((w) => w.id === choice.vehicle)) {
      const sp = this.spawns.find((x) => x.def.id === choice.spawnId);
      const kind = !sp || sp.def.kind === 'base' || sp.def.kind === 'staging' || sp.def.kind === 'airfield' ? 'base' : 'forward';
      if (spawnVehicles(choice.faction, kind).includes(choice.vehicle)) {
        this.clearAbandoned();
        const target = this.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
        const v = this.spawnVehicle(choice.faction, choice.vehicle, s.pos.x + 3, s.pos.z + 3, this.faceToward(s.pos, target));
        v.tag = 'requested';
        s.pos.copy(v.pos);
        this.boardVehicle(v, v.driverSeat);
      }
    }
    // A tank on call at the chosen spawn point: the player's soldier is its crew (out of it he is his class again).
    if (sc.mode === 'infantry' && isDeployTank(choice.faction, choice.vehicle)) {
      if (this.tankCooldown() > 0) {
        this.say('Motor pool', 'No tank ready yet. Deploying on foot.');
        return;
      }
      this.lastTankDeploy = this.time;
      this.clearRequestedTanks();
      const id = choice.vehicle;
      const spec = findTank(id);
      const at = this.spawns.find((x) => x.def.id === choice.spawnId)?.pos ?? s.pos;
      const target = this.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
      const yaw = this.faceToward(at, target);
      const spot = this.tankSpot(at.x, at.z, spec.width, spec.length, yaw, spec);
      const t = this.spawnTank(choice.faction, id, new Vector3(spot.x, 0, spot.z), yaw, false, customization.tankCamo[id] ?? 0);
      t.applyAmmoMix(customization.tankAmmo?.[id] ?? 0);
      t.name = `${profile.callsign} (${t.spec.name})`;
      t.playerControlled = true;
      t.occupant = s;
      t.autoRange = settings.realismOptions.autoRange;
      s.pos.set(t.pos.x, t.pos.y, t.pos.z);
      s.inVehicle = true;
      s.model.root.visible = false;
      this.requestedTanks.push(t);
      this.playerTank = t;
      this.startEngine('tank');
    }
  }

  /**
   * Leaves the player's tank without getting out (redeploy while it was still rolling): it stops and stands empty,
   * so it neither drives off on the last throttle nor counts as manned for the requested-tank cap.
   */
  releasePlayerTank(): void {
    const t = this.playerTank;
    if (!t || !t.playerControlled) return;
    t.playerControlled = false;
    t.occupant = null;
    t.throttle = 0;
    t.steer = 0;
    t.mgTrigger = false;
  }

  /** Tanks the player called up on the deploy screen (infantry battles), oldest first. */
  private requestedTanks: Tank[] = [];
  private lastTankDeploy = -1;

  /** Seconds before the player may deploy in a tank again. */
  tankCooldown(): number {
    return tankCooldownLeft(this.lastTankDeploy, this.time);
  }

  /** Takes the player's oldest unmanned requested tanks (empty or wrecked) off the map, keeping a couple. */
  private clearRequestedTanks(): void {
    this.requestedTanks = this.requestedTanks.filter((t) => this.tanks.includes(t));
    const list = this.requestedTanks.map((t) => ({ t, manned: t.alive && (t.remote || t.playerControlled || !!t.occupant) }));
    for (const { t } of tanksToClear(list)) {
      this.tankAI.delete(t);
      this.removeTank(t);
      this.requestedTanks.splice(this.requestedTanks.indexOf(t), 1);
    }
  }

  /**
   * Open ground near (x, z) for a tank: not in a building or water, clear of walls, vehicles and other tanks. A tank
   * that wades or swims (`spec.fordM`: the Shermans landing at Omaha) may be put down in the water at a spawn on the
   * beach: a DD out in the shallows deep enough to swim, a wading tank at the waterline.
   */
  private tankSpot(x: number, z: number, w: number, l: number, yaw: number, spec?: TankSpec): { x: number; z: number } {
    const world = this.world, col = world.col, wl = world.terrain.waterLevel;
    const wet = !!spec && fordDepth(spec) > 1 && world.heightAt(x, z) < wl + 0.3;
    // landing in the water: the lane ahead (80 m up the beach, through the outer belt of Belgian gates) must be
    // clear too, or the tank's first move ends against an obstacle
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const laneBlocked = (px: number, pz: number): boolean => {
      const g = col.heightAt(px, pz);
      return !!col.overlapsFootprint(px + fx * 40, pz + fz * 40, w / 2 + 1, 40, yaw, g + 0.2, g + 4.5);
    };
    if (wet && spec!.swimKmh !== undefined) {
      // a DD: the nearest water between 1 and 1.6 m deep (the screen up, on its propellers)
      for (let r = 6; r <= 90; r += 6) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2 + r * 0.3;
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          const d = wl - world.heightAt(px, pz);
          if (d < 1.0 || d > 1.6) continue;
          if (this.tanks.some((t) => Math.hypot(t.pos.x - px, t.pos.z - pz) < l / 2 + 1.5 + t.spec.length / 2)) continue;
          if (col.overlapsFootprint(px, pz, w / 2 + 0.5, l / 2 + 0.5, yaw, world.heightAt(px, pz) + 0.3, world.heightAt(px, pz) + 2.5, true)) continue;
          if (laneBlocked(px, pz)) continue;
          return { x: px, z: pz };
        }
      }
    }
    const minH = wet ? wl - Math.min(0.7, fordDepth(spec!) - 0.4) : wl + 0.3;
    for (let r = 6; r <= 40; r += 3) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + r * 0.3;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (world.nav && !world.nav.isFree(px, pz) && !(wet && world.heightAt(px, pz) < wl + 0.3)) continue;
        if (world.insideBuilding(px, pz, Math.max(w, l) / 2 + 1) || world.heightAt(px, pz) < minH) continue;
        const g = col.heightAt(px, pz);
        if (col.overlapsFootprint(px, pz, w / 2 + 0.5, l / 2 + 0.5, yaw, g + 0.3, g + 2.5, true)) continue;
        const room = l / 2 + 1.5;
        if (this.vehicles.some((v) => Math.hypot(v.pos.x - px, v.pos.z - pz) < room + v.spec.length / 2)) continue;
        if (this.tanks.some((t) => Math.hypot(t.pos.x - px, t.pos.z - pz) < room + t.spec.length / 2)) continue;
        if (wet && world.heightAt(px, pz) < wl + 0.3 && laneBlocked(px, pz)) continue;
        return { x: px, z: pz };
      }
    }
    return this.vehicleSpot(x, z, w, l, yaw);
  }

  /** Keeps at most a few requested vehicles standing empty on the map (the oldest go first). */
  private clearAbandoned(): void {
    const empty = this.vehicles.filter((v) => v.tag === 'requested' && v.alive && v.seats.every((o) => o === null || o === false));
    for (const v of empty.slice(0, Math.max(0, empty.length - 5))) {
      this.world.scene.remove(v.model);
      this.vehicles.splice(this.vehicles.indexOf(v), 1);
    }
  }

  startEngine(kind: 'aircraft' | 'tank' | 'vehicle'): void {
    this.stopEngine();
    const owner = kind === 'aircraft' ? this.playerAircraft : kind === 'tank' ? this.playerTank : this.playerVehicle;
    if (!owner) return;
    if (kind === 'vehicle' && this.playerVehicle!.spec.kind === 'bicycle') return; // pedal power: no engine
    const radial = kind === 'aircraft' && (this.playerAircraft!.spec.id.startsWith('pzl') || this.playerAircraft!.spec.id === 'do17z');
    this.engine = audio.engine(kind === 'tank' || (kind === 'vehicle' && this.playerVehicle!.spec.kind === 'truck') ? 'tank' : radial ? 'radial' : 'inline');
    this.engineOwner = owner;
  }

  stopEngine(): void {
    this.engine?.stop();
    this.engine = null;
    this.engineOwner = null;
  }

  /** Player in a soldier body enters a nearby friendly vehicle. */
  tryEnterVehicle(target?: Combatant): boolean {
    const s = this.playerSoldier;
    if (!s || !s.alive) return false;
    for (const v of this.vehicles) {
      if (target && v !== target) continue;
      if (!v.alive || v.faction !== s.faction || Math.abs(v.drive.speed) > 3) continue;
      if (v.pos.distanceTo(s.pos) > v.spec.length * 0.75 + 1.5) continue;
      const seat = v.freeSeat(!v.hasDriver);
      if (seat < 0) continue;
      this.boardVehicle(v, seat);
      return true;
    }
    for (const t of this.tanks) {
      if (target && t !== target) continue;
      if (!t.alive || t.faction !== s.faction || t.playerControlled) continue;
      if (t.pos.distanceTo(s.pos) > Math.max(4, t.spec.length * 0.8)) continue;
      // Take over the tank (the AI crew becomes yours).
      this.tankAI.delete(t);
      t.playerControlled = true;
      t.occupant = s;
      t.autoRange = settings.realismOptions.autoRange;
      s.inVehicle = true;
      s.model.root.visible = false;
      this.playerTank = t;
      this.startEngine('tank');
      return true;
    }
    for (const a of this.aircraft) {
      if (target && a !== target) continue;
      if (!a.alive || a.faction !== s.faction || a.playerSeat >= 0 || !a.state.onGround || a.state.vel.length() > 3) continue;
      if (a.pos.distanceTo(s.pos) > a.spec.wingSpan * 0.6) continue;
      this.planeAI.get(a)?.dispose();
      this.planeAI.delete(a);
      a.playerSeat = 0;
      s.inVehicle = true;
      s.model.root.visible = false;
      this.playerAircraft = a;
      this.startEngine('aircraft');
      return true;
    }
    return false;
  }

  /** Puts the player soldier into a seat of a wheeled vehicle. */
  boardVehicle(v: WheeledVehicle, seat: number): void {
    const s = this.playerSoldier!;
    if (this.playerVehicle && this.playerSeat >= 0) this.playerVehicle.seats[this.playerSeat] = null;
    v.seats[seat] = s;
    s.inVehicle = true;
    s.model.root.visible = false;
    this.playerVehicle = v;
    this.playerSeat = seat;
    if (!profile.vehiclesUsed.includes(v.spec.id)) profile.vehiclesUsed.push(v.spec.id);
    this.startEngine('vehicle');
  }

  tryExitVehicle(): boolean {
    const v = this.playerVehicle;
    if (v && this.playerSoldier) {
      if (Math.abs(v.drive.speed) > 3) return false;
      const s = this.playerSoldier;
      const seatPos = v.seatWorld(this.playerSeat);
      const side = new Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw)).multiplyScalar((v.spec.seats[this.playerSeat].pos[0] < 0 ? -1 : 1) * (v.spec.width / 2 + 0.9));
      const p = seatPos.add(side);
      const free = this.world.nav?.nearestFree(p.x, p.z, 4) ?? { x: p.x, z: p.z };
      s.spawnAt(free.x, this.world.col.groundAt(free.x, free.z, v.pos.y + 1.5), free.z, v.yaw);
      s.vel.set(0, 0, 0);
      s.inVehicle = false;
      s.model.root.visible = true;
      v.seats[this.playerSeat] = null;
      if (this.playerSeat === v.driverSeat) {
        v.input.throttle = 0;
        v.input.brake = true;
      }
      this.playerVehicle = null;
      this.playerSeat = -1;
      this.stopEngine();
      return true;
    }
    const t = this.playerTank;
    if (t && t.alive && Math.abs(t.drive.speed) < 2) {
      const s = t.occupant ?? this.spawnSoldier(t.faction, InfantryClass.Engineer);
      const r = new Vector3(Math.cos(t.yaw), 0, -Math.sin(t.yaw)).multiplyScalar(t.spec.width / 2 + 1.2);
      const p = t.pos.clone().add(r);
      s.spawnAt(p.x, this.world.col.groundAt(p.x, p.z, t.pos.y + 1.5), p.z, t.yaw);
      s.inVehicle = false;
      s.isPlayer = true;
      s.name = profile.callsign;
      s.model.root.visible = true;
      t.occupant = null;
      t.playerControlled = false;
      t.throttle = 0;
      t.steer = 0;
      t.mgTrigger = false;
      this.playerTank = null;
      this.playerSoldier = s;
      this.stopEngine();
      return true;
    }
    const a = this.playerAircraft;
    if (a && a.alive && a.state.onGround && a.state.vel.length() < 2) {
      const p = a.pos.clone().add(new Vector3(Math.cos(0) * a.spec.wingSpan * 0.6, 0, 0));
      const s = this.spawnSoldier(a.faction, InfantryClass.Rifleman, new Vector3(p.x, this.world.col.heightAt(p.x, p.z), p.z));
      s.isPlayer = true;
      s.name = profile.callsign;
      a.playerSeat = -1;
      this.playerAircraft = null;
      this.playerSoldier = s;
      this.stopEngine();
      return true;
    }
    return false;
  }

  get playerAlive(): boolean {
    if (this.playerSoldier) return this.playerSoldier.alive;
    if (this.playerTank) return this.playerTank.alive;
    if (this.playerAircraft) return this.playerAircraft.alive;
    return false;
  }

  get playerDeployed(): boolean {
    return !!(this.playerSoldier || this.playerTank || this.playerAircraft);
  }

  // ------------------------------------------------------------------------------------------
  // Update
  // ------------------------------------------------------------------------------------------
  update(dt: number): void {
    this.time += dt;
    this.bikeCheckT -= dt;
    if (this.bikeCheckT <= 0 && !this.netClient) {
      this.bikeCheckT = 10;
      this.stockBikes();
      this.cavalry.stock();
    }
    this.hitMarker = Math.max(0, this.hitMarker - dt);
    const sc = this.scenario;

    // AI
    this.updateSquads(dt);
    // (a man far off, drawn as an impostor, acts every other step with the time of both, every third beyond
    // 400 m: a fraction of the AI cost of a crowded beach, invisible at that distance)
    this.aiStep++;
    for (const [s, ai] of this.soldierAI) {
      if (!s.alive || s.mount || s.boat || this.crews.busy(s) || this.cavalry.busy(s)) continue;
      const every = s.impostor && ai.lod > 0 ? (ai.lod >= 2 ? 3 : 2) : 1;
      if (every > 1 && ai.lagDt < 0.15 && (this.aiStep + s.id) % every !== 0) {
        ai.lagDt += dt;
        continue;
      }
      ai.update(dt + ai.lagDt, this);
      ai.lagDt = 0;
    }
    // crews of the emplaced weapons (their men are left alone by the infantry AI meanwhile)
    if (this.playerGun && (this.playerGun.gunner !== this.playerSoldier || !this.playerSoldier?.alive)) this.playerGun = null;
    this.crews.update(dt, this, (s) => this.soldierAI.has(s));
    for (const g of this.emplaced) g.update(dt, this);
    this.crews.afterGuns();
    for (const [t, ai] of this.tankAI) if (t.alive) ai.update(dt, this);
    for (const ai of this.planeAI.values()) ai.update(dt, this);

    // Other players and (on clients) the host's soldiers and vehicles
    this.net?.update(dt);

    // Entities (the horses and the boats first: their riders sit where they are this frame)
    this.landing?.update(dt);
    this.fleet?.update(dt);
    for (const bt of this.boats) bt.update(dt, this);
    this.world.water?.setHoles(this.boats.map((bt) => bt.wellHole()).filter((h): h is NonNullable<typeof h> => !!h));
    this.cavalry.update(dt);
    for (const s of this.soldiers) s.update(dt, this);
    this.crowd.update(audio.listenerPos);
    this.separateSoldiers();
    for (const t of this.tanks) t.update(dt, this);
    for (const a of this.aircraft) a.update(dt, this);
    for (const g of this.aaGuns) g.update(dt, this);
    for (const ai of this.convoyAI.values()) ai.update(dt, this);
    for (const v of this.vehicles) {
      v.update(dt, this);
      if (v !== this.playerVehicle) v.showFigures(true);
    }
    this.debris.update(dt);
    this.simDepth++;
    this.grenades.update(dt, this);
    this.simDepth--;
    this.events.update(this);
    this.scenario.everyStep?.(this, dt);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at > this.time) continue;
      const t = this.timers[i];
      this.timers.splice(i, 1);
      t.fn();
    }
    for (const c of this.crates) c.update(dt);
    for (let i = this.groundItems.length - 1; i >= 0; i--) {
      const g = this.groundItems[i];
      g.age += dt;
      if (g.taken || g.age > 300) {
        this.world.scene.remove(g.root);
        this.groundItems.splice(i, 1);
      }
    }
    if (this.scenario.mode === 'aircraft') this.airAwareness(dt);

    // Suppression targets for projectiles
    this.projectiles.suppressible = this.soldiers.filter((s) => s.alive && !s.inVehicle).map((s) => ({
      center: s.center, faction: s.faction, isPlayer: s.isPlayer,
      suppress: (amt: number) => { s.injury.suppression = Math.min(1, s.injury.suppression + amt); },
    }));
    this.simDepth++;
    this.projectiles.update(dt, this);
    this.simDepth--;
    this.effects.update(dt);

    // Objectives
    const prevActive = this.mission.activeCapture;
    if (!this.netClient) this.mission.update(dt, (z) => {
      let pl = 0, de = 0;
      for (const s of this.soldiers) {
        if (!s.alive || s.inVehicle) continue;
        if (Math.hypot(s.pos.x - z.x, s.pos.z - z.z) < z.radius) s.faction === Faction.Poland ? pl++ : de++;
      }
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (Math.hypot(t.pos.x - z.x, t.pos.z - z.z) < z.radius) t.faction === Faction.Poland ? (pl += 2) : (de += 2);
      }
      return { pl, de };
    });
    if (this.mission.activeCapture !== prevActive) {
      for (const ai of this.soldierAI.values()) this.assignOrder(ai);
      const zone = this.mission.activeCapture?.zone?.def;
      const lost = prevActive?.zone?.def;
      if (zone) for (const [t, ai] of this.tankAI) {
        // a defending tank still sent to the objective just lost falls back to the next one (it would otherwise
        // drive into the attackers' new forward spawn); the others hold where they are half the time
        const toLost = !!lost && !!ai.objective && Math.hypot(ai.objective.x - lost.x, ai.objective.z - lost.z) < lost.radius + 40;
        if (t.faction === sc.attacker || toLost || this.rng.next() < 0.5) ai.objective = { x: zone.x + this.rng.range(-25, 25), z: zone.z + this.rng.range(-25, 25) };
      }
    }

    // Reinforcements
    if (sc.mode !== 'aircraft' && !this.netClient) {
      for (const f of [Faction.Poland, Faction.Germany]) {
        // the side landing from the ships has no reinforcement on the beach: its men come by boat (LandingDirector)
        if (this.landing?.fromShips && f === this.landing.faction) continue;
        this.spawnTimer[f] -= dt;
        // men waiting offshore in a loading landing craft are not in the field yet: the next wave fills up while the
        // last one fights (at most a boatload over the force size)
        const waiting = Math.min(WAVE_EXTRA, this.soldiers.filter((s) => s.faction === f && s.alive && !s.isPlayer && s.boat instanceof LandingCraft && s.boat.run.phase === 'loading').length);
        const alive = this.soldiers.filter((s) => s.faction === f && s.alive && !s.isPlayer).length - waiting;
        if (alive < this.forceSize(f) && this.spawnTimer[f] <= 0 && this.mission.tickets[f] > 0 && !this.mission.result) {
          this.spawnTimer[f] = sc.reinforceS?.[f] ?? (f === sc.attacker ? 2.5 : 4);
          this.spawnAISoldier(f);
        }
      }
      if (sc.mode === 'tank') this.respawnTanks(dt);
    }
    // Ambient naval bombardment at Westerplatte (keeps clear of the player).
    if (this.layout.bombardFrom && this.layout.bombardArea && !this.mission.result && !this.netClient) {
      this.bombardTimer -= dt;
      if (this.bombardTimer <= 0) {
        // Ship's guns fire on the garrison where it is actually fighting (random each salvo, keeping
        // clear of German troops and the player); the area only guides the choice and is the fallback.
        this.bombardTimer = 18 + this.rng.range(0, 22);
        const A = this.layout.bombardArea;
        const c = { x: (A.minX + A.maxX) / 2, z: (A.minZ + A.maxZ) / 2 };
        const r = Math.min(A.maxX - A.minX, A.maxZ - A.minZ) / 2;
        barrage(this, c, r, 1 + Math.floor(this.rng.range(0, 3)), 18, this.layout.bombardFrom, 4 + this.rng.range(0, 6), { firing: Faction.Germany });
      }
    }
    // Remove old corpses and wrecks
    this.cleanup();
    // Engine sound
    if (this.engine && this.engineOwner) {
      if (this.engineOwner === this.playerAircraft && this.playerAircraft) {
        const s = this.playerAircraft.state;
        this.engine.set(s.pos, s.engineRunning ? 0.3 + 0.7 * s.throttleActual : 0, s.engineRunning ? 0.4 + 0.6 * s.throttleActual : 0);
      } else if (this.engineOwner === this.playerVehicle && this.playerVehicle) {
        const v = this.playerVehicle;
        const on = v.alive && v.drive.engineOn;
        const rpm = Math.min(1, 0.22 + Math.abs(v.input.throttle) * 0.35 + Math.abs(v.drive.speed) / (v.spec.maxRoadKmh / 3.6) * 0.6);
        this.engine.set(v.pos, on ? rpm : 0, on ? 0.3 + Math.abs(v.input.throttle) * 0.5 : 0);
      } else if (this.engineOwner instanceof LandingCraft) {
        const bt = this.engineOwner;
        if (this.playerSoldier?.boat !== bt || !bt.alive) this.stopEngine();
        else this.engine.set(bt.pos, 0.3 + 0.6 * Math.min(1, Math.abs(bt.speed) / 4.6), 0.35 + 0.5 * Math.min(1, Math.abs(bt.speed) / 4.6));
      } else if (this.engineOwner === this.playerTank && this.playerTank) {
        const t = this.playerTank;
        const rpm = Math.min(1, 0.25 + Math.abs(t.throttle) * 0.5 + Math.abs(t.drive.speed) / 12);
        this.engine.set(t.pos, t.alive ? rpm : 0, t.alive ? 0.4 + Math.abs(t.throttle) * 0.6 : 0);
      }
    }
    // Air missions end on the ground: objectives done, then land at a friendly field.
    if (this.mission.result && this.scenario.mode === 'aircraft' && this.mission.result.winner === this.playerFaction && !this.landedAtBase) {
      const a = this.playerAircraft;
      if (a && a.alive && !a.state.onGround) {
        if (!this.awaitingLanding) this.say('Command', 'Objectives complete. Return to base and land.');
        this.awaitingLanding = true;
      } else if (a && a.alive && a.state.onGround && a.state.vel.length() < 2) {
        const rw = this.homeRunway(this.playerFaction, a.pos);
        if (rw && Math.hypot(rw.x - a.pos.x, rw.z - a.pos.z) < 1500) {
          this.landedAtBase = true;
          this.awaitingLanding = false;
          this.say('Ground crew', 'Welcome back. Aircraft secured.');
        }
      } else {
        this.awaitingLanding = false;
      }
    }
    if (this.mission.result && !this.resultRecorded) {
      this.resultRecorded = true;
      profile.missionsPlayed++;
      if (this.mission.result.winner === this.playerFaction) profile.missionsWon++;
      awardBattleEnd(this, this.mission.result.winner === this.playerFaction, this.mission.elapsed); // coins
      saveProfile();
    }
  }

  /**
   * What the player's side knows about enemy aircraft: what the player can see (range and
   * aspect), plus periodic reports from the ground observer network (Polish side) or the bomber
   * formation (German side).
   */
  private airAwareness(dt: number): void {
    const me = this.playerAircraft;
    this.detectTimer -= dt;
    if (me && this.detectTimer <= 0) {
      this.detectTimer = 0.5;
      for (const c of this.aircraft) {
        if (!c.alive || c.faction === this.playerFaction) continue;
        const d = c.pos.distanceTo(me.pos);
        const visual = c.spec.role === 'mediumBomber' ? 6000 : 3500;
        if (d < visual) this.detected.set(c, { t: this.time, pos: c.pos.clone(), reported: false });
      }
    }
    this.radioTimer -= dt;
    if (this.radioTimer <= 0) {
      this.radioTimer = 40;
      const formation = this.aircraft.find((a) => a.alive && a.tag === 'bombers');
      const home = this.runways.find((r) => r.faction === this.playerFaction);
      if (formation && home) {
        const rel = formation.pos.clone().sub(new Vector3(home.rw.x, 0, home.rw.z));
        const brg = Math.round(compassHeadingDeg(rel.clone().setY(0).normalize()));
        const km = Math.round(rel.setY(0).length() / 1000);
        const hdg = Math.round(compassHeadingDeg(formation.forward()) / 10) * 10;
        const alt = Math.round(formation.pos.y / 100) * 100;
        if (this.playerFaction === Faction.Poland) {
          this.say('Observation post', `Bomber formation, bearing ${brg} from the airfield, ${km} km, about ${alt} m, heading ${hdg}.`);
          if (this.time < 60) this.say('Squadron leader', 'Scramble! Climb east of the river and meet them head-on.');
        } else {
          this.say('Bomber leader', `Formation at ${alt} m, heading ${hdg}. Watch for fighters from the east.`);
        }
        for (const a of this.aircraft) if (a.alive && a.tag === 'bombers') this.detected.set(a, { t: this.time, pos: a.pos.clone(), reported: true });
      }
    }
  }

  private tankRespawn: Record<number, number> = { [Faction.Poland]: 0, [Faction.Germany]: 0 };

  private respawnTanks(dt: number): void {
    for (const f of [Faction.Poland, Faction.Germany]) {
      const alive = this.tanks.filter((t) => t.faction === f && t.alive && !t.playerControlled).length;
      this.tankRespawn[f] -= dt;
      if (alive < 3 && this.tankRespawn[f] <= 0 && this.mission.tickets[f] > 4 && !this.mission.result) {
        this.tankRespawn[f] = 45;
        const p = this.spawnPoint(f, undefined, true);
        const ids = f === Faction.Poland ? ['7tp', 'vickers_e', 'tks'] : ['pz2c', 'pz1b', 'pz3e', 'pz2c', 'pz4c'];
        const zone = this.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
        this.spawnTank(f, this.rng.pick(ids), p, this.faceToward(p, zone), true);
      }
    }
  }

  private separateSoldiers(): void {
    const list = this.soldiers.filter((s) => s.alive && !s.inVehicle && !s.mount && !s.boat);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.5 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (0.7 - d) * 0.5;
        if (push <= 0) continue;
        a.pos.x -= (dx / d) * push;
        a.pos.z -= (dz / d) * push;
        b.pos.x += (dx / d) * push;
        b.pos.z += (dz / d) * push;
      }
      // Keep soldiers out of tanks
      for (const t of this.tanks) {
        const dx = a.pos.x - t.pos.x, dz = a.pos.z - t.pos.z;
        const r = t.spec.length * 0.5 + 0.4;
        const d = Math.hypot(dx, dz);
        if (d < r && d > 1e-3) {
          a.pos.x = t.pos.x + (dx / d) * r;
          a.pos.z = t.pos.z + (dz / d) * r;
        }
      }
    }
  }

  /**
   * The fallen stay where they fell for the whole battle (a body at rest is frozen and costs no
   * simulation, see Soldier.freezeBody); their AI is let go after a while. Only past MAX_BODIES, a
   * guard for marathon sessions, does the oldest body far from the player go.
   */
  private cleanup(): void {
    let bodies = 0;
    for (const s of this.soldiers) {
      if (s.alive) continue;
      bodies++;
      if (s.deathTime > 45 && this.soldierAI.has(s)) {
        this.soldierAI.get(s)?.update(0, this);
        this.soldierAI.delete(s);
      }
    }
    if (bodies > MAX_BODIES) {
      const pp = this.playerPosition();
      let oldest = -1;
      for (let i = 0; i < this.soldiers.length; i++) {
        const s = this.soldiers[i];
        if (s.alive || s.isPlayer || s.remote || !s.bodyFrozen) continue;
        if (pp && Math.hypot(s.pos.x - pp.x, s.pos.z - pp.z) < 150) continue;
        if (oldest < 0 || s.deathTime > this.soldiers[oldest].deathTime) oldest = i;
      }
      if (oldest >= 0) {
        const s = this.soldiers[oldest];
        this.soldierAI.get(s)?.update(0, this);
        this.soldierAI.delete(s);
        // removeSoldier also frees the body's bone texture (geometry and materials are shared)
        this.removeSoldier(s);
      }
    }
    for (let i = this.aircraft.length - 1; i >= 0; i--) {
      const a = this.aircraft[i];
      const t = this.world.terrain;
      const gone = a.tag === 'raid' && (a.pos.x < t.minX - 6000 || a.pos.x > t.maxX + 6000 || a.pos.z < t.minZ - 6000 || a.pos.z > t.maxZ + 6000);
      if (gone || (!a.alive && a.state.crashed && this.time - a.destroyedAt > 120 && a !== this.playerAircraft)) {
        this.world.scene.remove(a.model);
        this.planeAI.get(a)?.dispose();
        this.planeAI.delete(a);
        this.aircraft.splice(i, 1);
      }
    }
  }

  playerPosition(): Vector3 | null {
    if (this.playerSoldier && !this.playerSoldier.inVehicle) return this.playerSoldier.pos;
    if (this.playerVehicle) return this.playerVehicle.pos;
    if (this.playerTank) return this.playerTank.pos;
    if (this.playerAircraft) return this.playerAircraft.pos;
    return null;
  }

  /** Aircraft types the player may pick for a faction in this scenario. */
  static aircraftChoices(f: Faction): string[] {
    return AIRCRAFT.filter((a) => a.side === f && (f === Faction.Poland ? !isBomber(a) || a.id === 'pzl_23b' : a.role === 'fighter' || a.role === 'heavyFighter' || a.id === 'ju87b1')).map((a) => a.id);
  }

  /** Lays items on the ground in front of a soldier (or where he fell). */
  dropItems(s: Soldier, stacks: Stack[]): void {
    const f = s.forwardFlat();
    stacks.forEach((st, k) => {
      const x = s.pos.x + f.x * 0.9 + f.z * (k - 0.5) * 0.35, z = s.pos.z + f.z * 0.9 - f.x * (k - 0.5) * 0.35;
      this.addGroundItem(st, x, z, s.yaw + 1.2 + k * 0.4);
    });
  }

  private addGroundItem(st: Stack, x: number, z: number, yaw: number): void {
    const g = new GroundItem(st, new Vector3(x, this.world.col.heightAt(x, z), z), yaw);
    this.groundItems.push(g);
    this.world.scene.add(g.root);
    // keep the scene light: the oldest go first
    if (this.groundItems.length > 60) this.groundItems[0].taken = true;
  }

  /**
   * Picks up one unit of a ground item (a weapon swaps with the one carried, which is left there).
   * Returns the reason when it cannot be taken.
   */
  pickUp(s: Soldier, g: GroundItem): string | null {
    const stock: Stack[] = [{ ...g.stack }];
    const r = takeOne(s, stock, 0);
    if (!r.ok) return r.reason ?? 'Cannot take';
    g.stack.count = stock[0].count;
    if (g.stack.count <= 0) g.taken = true;
    // whatever was swapped out lies where the new item was
    for (const st of stock.slice(1)) if (st.count > 0) this.addGroundItem({ ...st, full: 0 }, g.pos.x + 0.3, g.pos.z + 0.2, s.yaw + 2);
    s.inventoryChanged();
    return null;
  }

  /** Fallen soldiers (not in a vehicle) within `r` metres of a point. */
  bodiesNear(p: Vector3, r: number): Soldier[] {
    const out: Soldier[] = [];
    for (const b of this.soldiers) {
      if (b.alive || b.inVehicle || b.stripped) continue;
      if (Math.abs(b.pos.x - p.x) > r || Math.abs(b.pos.z - p.z) > r) continue;
      if (Math.hypot(b.pos.x - p.x, b.pos.z - p.z) <= r) out.push(b);
    }
    return out;
  }

  /**
   * AI soldiers short of ammunition take it from the fallen they pass (or lie beside): a short
   * pause, then the pouches of a body within reach that carry rounds for their weapons.
   */
  private scavenge(): void {
    if (this.netClient) return;
    for (const [s] of this.soldierAI) {
      if (!s.alive || s.inVehicle || s.remote || s.busy > 0) continue;
      const w = s.weapons[0];
      if (!w || w.spec.reserve <= 0 || w.reserve >= w.spec.reserve * 0.35) continue;
      for (const body of this.bodiesNear(s.pos, 3.5)) {
        const got = s.ammoFrom(body, true);
        if (got.rounds <= 0) continue;
        s.busy = 1.6;
        s.busyLabel = 'Taking ammunition';
        break;
      }
    }
  }

  /**
   * The player takes from a fallen soldier: his weapon (own one left in its place) or, with
   * `weapon` null, the ammunition that fits. Returns a note for the HUD, or null when done.
   */
  takeFromBody(s: Soldier, body: Soldier, weapon: WeaponState | null): string | null {
    if (body.alive || s.busy > 0) return 'Busy';
    if (weapon) {
      if (!s.takeWeaponFrom(body, weapon)) return 'Cannot take';
      return null;
    }
    const got = s.ammoFrom(body, true);
    if (got.rounds <= 0) return got.onBody > 0 ? 'Ammunition pouches full' : 'No ammunition that fits';
    s.busy = 1.2;
    s.busyLabel = 'Taking ammunition';
    return null;
  }

  // ------------------------------------------------------------------------------------------
  // Online: puppets of entities simulated elsewhere
  // ------------------------------------------------------------------------------------------
  spawnPuppet(f: Faction, cls: InfantryClass, pos: Vector3, yaw: number, name?: string): Soldier {
    const s = this.spawnSoldier(f, cls, pos);
    s.remote = true;
    s.yaw = yaw;
    if (name) s.name = name;
    return s;
  }

  removeSoldier(s: Soldier): void {
    const i = this.soldiers.indexOf(s);
    if (i < 0) return;
    gunOf(s)?.unman(s);
    this.crews.forget(s);
    this.cavalry.forget(s);
    this.bodyParents.delete(s);
    s.model.root.parent?.remove(s.model.root);
    this.soldiers.splice(i, 1);
    this.bodies.remove(s);
    s.dropBaked();
    const seen = new Set<object>();
    s.model.root.traverse((o) => {
      const sk = (o as unknown as { skeleton?: { dispose(): void } }).skeleton;
      if (sk && !seen.has(sk)) {
        seen.add(sk);
        sk.dispose();
      }
    });
  }

  /** A landing craft in a lane: loading at (x, z), to land at (tx, tz). */
  spawnBoat(f: Faction, lane: string, x: number, z: number, tx: number, tz: number, wait: number): LandingCraft {
    const bt = new LandingCraft(f, wait, Math.floor(this.rng.next() * 1e6));
    bt.tag = lane;
    bt.target.x = tx;
    bt.target.z = tz;
    bt.place(x, z, Math.atan2(-(tx - x), -(tz - z)), this.world.terrain.waterLevel);
    this.adoptBoat(bt);
    return bt;
  }

  adoptBoat(bt: LandingCraft): void {
    this.world.scene.add(bt.model);
    this.boats.push(bt);
  }

  removeBoat(bt: LandingCraft): void {
    const i = this.boats.indexOf(bt);
    if (i < 0) return;
    for (const s of [...bt.seats, ...bt.exiting.map((e) => e.s)]) if (s) bt.unboard(s);
    this.world.scene.remove(bt.model);
    this.boats.splice(i, 1);
  }

  /** The player into the landing craft loading in a lane (online clients: one of the host's boats). */
  private boardLanding(s: Soldier, lane: string): void {
    const bt = this.landing ? this.landing.boatFor(lane) : loadingBoat(this.boats, lane, true);
    const seat = bt ? bt.board(s, this.landing ? -1 : bt.freeSeat(true)) : -1;
    if (!bt || seat < 0) {
      this.say('Beachmaster', 'No landing craft loading in that lane: you go in with the men already in the water.');
      return;
    }
    // a wave with him: the men waiting offshore join his boat, new men make up the rest
    if (this.landing) {
      const owed = this.landing.gatherFor(bt);
      for (let i = 0; i < owed && bt.freeSeat() >= 0 && this.mission.tickets[s.faction] > 0; i++) this.spawnAISoldier(s.faction, undefined, bt);
    }
    s.yaw = bt.yaw;
    s.pitch = 0;
    s.setStance('crouch');
    this.stopEngine();
    this.engine = audio.engine('tank');
    this.engineOwner = bt;
    this.say('Coxswain', bt.run.wait - bt.run.t > 2 ? 'Get in and keep your heads down! We go as soon as she is full.' : 'Keep your heads down! Going in!');
  }

  /** The landing craft the player stands in, if any. */
  get playerBoat(): LandingCraft | null {
    const b = this.playerSoldier?.boat;
    return b instanceof LandingCraft ? b : null;
  }

  /** F at the ramp of a grounded boat: the coxswain drops it now (online, the host is asked). */
  requestRamp(bt: LandingCraft): void {
    if (!bt.grounded || bt.run.ramp > 0) return;
    if (bt.remote) this.net?.onRampRequest(bt);
    else bt.openRequested = true;
  }

  adoptVehicle(v: WheeledVehicle): void {
    v.showFigures(true);
    this.world.scene.add(v.model);
    this.vehicles.push(v);
  }

  removeVehicle(v: WheeledVehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i < 0) return;
    this.world.scene.remove(v.model);
    this.vehicles.splice(i, 1);
  }

  adoptTank(t: Tank, x: number, z: number, yaw: number): void {
    t.place(x, z, yaw, this);
    this.world.scene.add(t.model);
    this.tanks.push(t);
  }

  removeTank(t: Tank): void {
    const i = this.tanks.indexOf(t);
    if (i < 0) return;
    this.world.scene.remove(t.model);
    this.tanks.splice(i, 1);
  }

  /** The player gets up on a horse. Online, a horse simulated elsewhere becomes ours to simulate (netSync settles
   *  a clash: a ridden horse stays with its rider's machine). */
  mountHorse(h: Horse): boolean {
    const s = this.playerSoldier;
    if (!s || !s.alive || s.inVehicle || this.playerGun || !h.alive || h.rider) return false;
    if (h.remote) {
      h.remote = false;
      h.drive.speed = 0;
    }
    return h.mount(s);
  }

  /** The player gets down from his horse (false if there is no room beside it). */
  dismountHorse(): boolean {
    const h = this.playerSoldier?.mount;
    if (!h) return false;
    h.drive.speed = Math.min(h.drive.speed, 0.5);
    return h.dismount(this);
  }

  /** Puts the player back on foot beside his vehicle (also when a shared vehicle disappears). */
  leaveVehicle(): void {
    const v = this.playerVehicle;
    if (!v) return;
    v.drive.speed = 0;
    this.tryExitVehicle();
  }

  dispose(): void {
    // Frozen bodies detached from the scene graph: put them back so World.dispose frees their skeletons
    // (bone textures) and materials too.
    for (const [s, parent] of this.bodyParents) if (!s.model.root.parent) parent.add(s.model.root);
    this.bodyParents.clear();
    setActiveNations();
    setBattleTanks();
    this.net?.dispose();
    this.stopEngine();
    for (const ai of this.planeAI.values()) ai.dispose();
    this.planeAI.clear();
    // the battle's sound goes with it: the far-battle bed, queued reports, any loop left running, the ambience
    audio.endBattle();
    audio.setOccluder(null);
    audio.setInterior(0);
    this.crowd.dispose();
    this.bodies.dispose();
    this.world.dispose();
  }
}
