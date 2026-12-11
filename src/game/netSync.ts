// Online battle replication (see online/room.ts for the transport).
//
// Roles. The host runs the full battle: AI soldiers, AI tanks and vehicles, scripted events and the
// objectives. Clients run the same map and physics but no AI and no mission logic; everything the
// host owns appears on a client as a "puppet" moved by the host's snapshots.
//
// Messages. Every machine sends one bundled message five times a second: the host a snapshot
// ("snap": its AI, its vehicles and tanks, the mission state, its own player, and everything that
// happened since the last one), a client its own state ("me": soldier, vehicles, shots, grenades, a
// death). Shots and grenades are re-fired on every machine, so tracers, cracks and impacts are the
// same everywhere.
//
// Damage. Each bullet and blast is simulated everywhere, but damage is applied only by the machine
// that owns the victim (the host for AI, each player for himself). Nobody is hit twice and nobody is
// hit behind cover on his own screen.
//
// Borrowed tanks. A player who climbs into a tank simulated on another machine (an AI tank of the
// host, or a tank another player left) takes it over: his machine starts simulating it (driving,
// turret, guns, the damage it takes) and sends it in its own list under the tank's network id. The
// owner sees its own tank arrive from someone else, stops its AI, turns its copy into a puppet that
// follows the borrower and marks it manned, so nobody else can climb in. When the borrower gets out,
// dies or leaves, he hands it back (with its damage and ammunition); the owner simulates it again,
// left standing where it was parked. If the owner's own player sat in it first, the owner says so
// and the borrower gets out again.
import { Vector3 } from 'three';
import { audio, ShotKind } from '../core/audio';
import { Faction, findMunition } from '../sim/ballistics';
import { findGrenade, findWeapon, InfantryClass } from '../sim/infantry';
import { findTank } from '../sim/armor';
import { findWheeled } from '../sim/vehicles';
import { Soldier } from '../entities/soldier';
import { Tank } from '../entities/tank';
import { WheeledVehicle } from '../entities/vehicle';
import { Horse } from '../entities/horse';
import { LandingCraft } from '../entities/boat';
import type { BoatPhase } from '../sim/boats';
import { GAITS } from '../sim/horses';
import { WeaponState } from '../entities/weapon';
import { TankAI } from '../ai/vehicleAI';
import { EmplacedGun, gunOf } from '../entities/emplacedGun';
import type { Combatant, ProjectileSpawn } from '../entities/types';
import type { GrenadeSpec } from '../sim/infantry';
import type { Room, RoomMessage } from '../online/room';
import type { Battle } from './battle';

const TICK = 1 / 5;
const PL = Faction.Poland;

type Shot = [number, number, number, number, number, number, string, number, string, string];
type Nade = [number, number, number, number, number, number, string, string];
type Boom = [number, number, number, number];
type SoldierState = [string, number, number, number, number, number, number, number, number, string, number, number, number];
type VehState = [string, string, number, number, number, number, number, number, number, number, number, number, number];
/** [nid, spec, side, x, y, z, yaw, pitch, roll, turret, gun, alive, manned, hand-off state (see handState)] */
type TankState = [string, string, number, number, number, number, number, number, number, number, number, number, number?, number[]?];
/** `bt`: the landing craft he stands in and his place in it ([boat network id, seat]). */
interface PlayerState { id: string; n: string; s: SoldierState; l: number; r: [string, number] | null; bt?: [string, number] | null }
/**
 * A landing craft (the host simulates them all): [nid, lane, x, y, z, yaw, phase (BOAT_PHASES), ramp open 0..1, ramp
 * rest angle, alive, target x, target z, [seat, soldier network id][] of the men in their places].
 */
type BoatState = [string, string, number, number, number, number, number, number, number, number, number, number, [number, string][]];
const BOAT_PHASES: BoatPhase[] = ['loading', 'underway', 'grounded', 'opening', 'open', 'retracting', 'leaving', 'gone', 'sunk'];
/** `rel`: borrowed tanks handed back to their owner since the last message, in their final state. */
/** `rr`: landing craft whose ramp a client's player asked to drop (F at the ramp), by network id. */
interface Events { shots: Shot[]; nades: Nade[]; booms?: Boom[]; say?: [string, string][]; kf?: string[]; died?: { by: string; how: string }; rel?: TankState[]; rr?: string[] }
/** Where a player is, whatever he is in (on foot, in a car, a tank or an aircraft), for the friend nameplates:
 *  [name, side, x, y, z, alive, kind, ride]. Sent even when there is no soldier (tank and air missions). `ride` is the
 *  network id of the vehicle or tank he sits in ('' on foot): every machine pins the name to its own copy of that
 *  vehicle, so it sits on the vehicle you see instead of trailing behind it at the beacon rate. */
type Beacon = [string, number, number, number, number, number, FriendKind, string?];
/**
 * An emplaced gun served by this machine's soldier (its player or its AI): [index in battle.emplaced, gunner's
 * network id, assistant's network id ('' none), traverse, elevation, rounds in the belt]. The machine whose
 * soldier serves a gun simulates it (its shots travel as ordinary shots); the others show its crew (puppets)
 * at the gun and its lay, and keep their own men and player off it.
 */
type EmState = [number, string, string, number, number, number];
/**
 * A horse this machine simulates: [nid, x, y, z, yaw, pitch, speed, gait index (GAITS), alive, rider's network id ('' none),
 * coat]. Whoever rides a horse simulates it: a player who mounts someone else's horse takes it over (Battle.mountHorse),
 * and the machine that had it follows his state from then on. Two claims at once: a ridden horse beats an empty one, and
 * otherwise the lower room id keeps it.
 */
type HorseState = [string, number, number, number, number, number, number, number, number, string, number];
/** `ln`: this machine's tanks lent to other players, [tank network id, borrower's room id]. */
interface Snap { ai: SoldierState[]; pl: PlayerState | null; veh: VehState[]; tk: TankState[]; ms: unknown; ev: Events; sc: Record<string, number>; fb?: Beacon | null; ln?: [string, string][]; em?: EmState[]; hs?: HorseState[]; bt?: BoatState[] }
interface Me { pl: PlayerState | null; veh: VehState[]; tk?: TankState[]; ev: Events; fb?: Beacon | null; ln?: [string, string][]; em?: EmState[]; hs?: HorseState[] }

export type FriendKind = 'foot' | 'car' | 'tank' | 'air';
/** A real player elsewhere in the room, as the HUD and the tactical map show him. */
export interface FriendMark {
  id: string; name: string; faction: Faction; pos: Vector3; kind: FriendKind; alive: boolean;
  /** Height of the top of his head (on foot) or of his vehicle above `pos`: the nameplate goes just above it. */
  top: number;
  /** This machine's copy of the vehicle or tank he sits in (null on foot or while it is not known here). */
  ride: WheeledVehicle | Tank | null;
}
interface FriendTrack extends FriendMark { tgt: Vector3; rideNid: string }

/** Nameplate heights above the position when nothing better is known. */
const DEFAULT_TOP: Record<FriendKind, number> = { foot: 2.15, car: 2.6, tank: 3, air: 4.5 };
const STANCE_TOP = { stand: 2.15, crouch: 1.65, prone: 0.9 } as const;

/** Top of a vehicle or tank with its crew (a rider's head sticks out above a motorcycle), plus a little air. */
function rideTop(c: WheeledVehicle | Tank): number {
  if (c.kind === 'vehicle') {
    const v = c as WheeledVehicle;
    const head = Math.max(...v.spec.seats.map((s) => s.pos[1])) + 0.9;
    return Math.max(v.spec.height, head) + 0.45;
  }
  if (c.kind === 'tank') return (c as Tank).spec.height + 0.6;
  return 4.5;
}

interface Target { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vz: number; t: number; ty?: number; gp?: number }
/** `src`: room id of the machine whose state it last followed; `h`: the last hand-off state received (tanks). */
interface Puppet<T> { e: T; tgt: Target; seen: number; src?: string; h?: number[] }

/** Room id of the machine that created a network id (`t:<owner>:<n>`). */
const ownerOf = (nid: string): string => nid.slice(2, nid.lastIndexOf(':'));
/** A borrowed tank not heard of for this long is taken back by its owner (seconds). Getting out hands it back at once
 *  (see giveBack); this only covers a borrower whose game stalled or whose hand-back was lost. */
const LEND_TIMEOUT = 5;

const round = (v: number, k = 100): number => Math.round(v * k) / k;
const KIND: Record<string, ShotKind> = { rifle: 'rifle', sniper: 'rifle', pistol: 'pistol', smg: 'smg', lmg: 'mg', mg: 'mg', atRifle: 'atRifle', launcher: 'atRifle' };

export class NetSync {
  readonly host: boolean;
  private acc = 0;
  private now = 0;
  private ev: Events = { shots: [], nades: [], booms: [], say: [], kf: [], rel: [], rr: [] };
  private readonly soldiers = new Map<string, Puppet<Soldier>>();
  private readonly vehicles = new Map<string, Puppet<WheeledVehicle>>();
  private readonly tanks = new Map<string, Puppet<Tank>>();
  /** Client: the host's landing craft. */
  private readonly boats = new Map<string, Puppet<LandingCraft>>();
  /** Horses simulated elsewhere: where to move them, and whose state they follow. */
  private readonly horseTgt = new Map<Horse, Target>();
  private readonly horseSrc = new Map<Horse, string>();
  private readonly lives = new Map<string, number>();
  private readonly corpses: { s: Soldier; at: number }[] = [];
  private readonly nids = new WeakMap<object, string>();
  /** Remote players riding in this machine's vehicles: vehicle -> seats. */
  private readonly riders = new Map<WheeledVehicle, Map<string, number>>();
  /** Kills per player (host keeps them; clients read their own). */
  scores: Record<string, number> = {};
  private life = 0;
  private readonly off: (() => void)[] = [];
  /** Last time anything was heard from each peer (ms). */
  readonly heard = new Map<string, number>();
  /** Other real players by room id: name, side and position (see Beacon). */
  private readonly friendTracks = new Map<string, FriendTrack>();
  /** Our tanks another player drives now: tank network id -> his room id. */
  private readonly lent = new Map<string, string>();
  /** Objectives of our AI tanks while lent out (their crews take them over again when they come home). */
  private readonly lentAI = new Map<string, TankAI['objective']>();
  /** Other machines' tanks our player drives now (network ids). */
  private readonly borrowed = new Set<string>();
  /** Client: battle time when the host left (-1 while the host is here). */
  private hostLeftAt = -1;

  /** Client: the host left a while ago, so nothing is running the AI or the objectives any more. */
  get hostGone(): boolean {
    return this.hostLeftAt >= 0 && this.now - this.hostLeftAt > 5;
  }

  constructor(private readonly b: Battle, readonly room: Room) {
    this.host = room.isHost;
    this.off.push(room.onMessage((m) => this.receive(m)));
    this.off.push(room.onChange(() => this.peersChanged()));
  }

  dispose(): void {
    for (const f of this.off.splice(0)) f();
  }

  // ------------------------------------------------------------------------------------------
  // Identity and ownership
  // ------------------------------------------------------------------------------------------
  /** Network id of a combatant this machine knows (its own entities or puppets). */
  nidOf(c: Combatant | null | undefined): string {
    if (!c) return '';
    const known = this.nids.get(c);
    if (known) return known;
    const me = this.room.me;
    let id = '';
    if (c.kind === 'soldier') id = (c as Soldier).isPlayer ? `p:${me}` : `s:${me}:${c.id}`;
    else if (c.kind === 'vehicle') id = `v:${me}:${c.id}`;
    else if (c.kind === 'tank') id = `t:${me}:${c.id}`;
    else if (c.kind === 'horse') id = `h:${me}:${c.id}`;
    else if (c.kind === 'boat') id = `b:${me}:${c.id}`;
    else id = `x:${me}:${c.id}`;
    this.nids.set(c, id);
    return id;
  }

  private entity(nid: string): Combatant | null {
    if (!nid) return null;
    if (nid === `p:${this.room.me}`) return this.b.playerSoldier;
    return this.soldiers.get(nid)?.e ?? this.vehicles.get(nid)?.e ?? this.tanks.get(nid)?.e ?? this.boats.get(nid)?.e ?? null;
  }

  /** True for anything simulated here (not a puppet). */
  owns(c: Combatant): boolean {
    return !(c as unknown as { remote?: boolean }).remote;
  }

  // ------------------------------------------------------------------------------------------
  // Local events to send
  // ------------------------------------------------------------------------------------------
  onLocalFire(p: ProjectileSpawn): void {
    const src = p.source;
    if (src && !this.owns(src)) return;
    let kind = '';
    if (src?.kind === 'soldier') kind = gunOf(src as Soldier)?.spec.shot ?? KIND[(src as Soldier).weapon.spec.category] ?? 'rifle';
    else if (src?.kind === 'tank') kind = p.munition.diameterMm >= 20 ? 'tankGun' : 'mg';
    else if (p.munition.kind !== 'bomb') kind = p.munition.diameterMm >= 20 ? 'cannon' : 'aircraftGun';
    const o = p.origin, v = p.velocity;
    this.ev.shots.push([round(o.x), round(o.y), round(o.z), round(v.x, 10), round(v.y, 10), round(v.z, 10), p.munition.id, p.tracer ? 1 : 0, this.nidOf(src), kind]);
  }

  onLocalNade(origin: Vector3, vel: Vector3, spec: GrenadeSpec, source: Combatant): void {
    if (!this.owns(source)) return;
    this.ev.nades.push([round(origin.x), round(origin.y), round(origin.z), round(vel.x), round(vel.y), round(vel.z), spec.id, this.nidOf(source)]);
  }

  /** Host: explosions that are not reproduced by a replicated shot or grenade (artillery, bombs). */
  onBoom(p: Vector3, kg: number): void {
    if (this.host) this.ev.booms!.push([round(p.x), round(p.y), round(p.z), kg]);
  }

  onSay(from: string, text: string): void {
    if (this.host) this.ev.say!.push([from, text]);
  }

  /** Host: kill feed and scores. Client: its own death goes to the host. */
  onKill(text: string, victim: Combatant, killer: Combatant | null, how: string): void {
    if (this.host) {
      this.ev.kf!.push(text);
      const k = this.creditOf(killer);
      if (killer && killer.faction !== victim.faction && k.startsWith('p:')) this.scores[k] = (this.scores[k] ?? 0) + 1;
    } else if (victim === this.b.playerSoldier) {
      this.ev.died = { by: this.nidOf(killer), how };
    }
  }

  /** Who gets the kill: a player for his soldier, and for a tank another player drives (his own or a borrowed one). */
  private creditOf(killer: Combatant | null): string {
    const k = this.nidOf(killer);
    if (!killer || killer.kind !== 'tank' || this.owns(killer) || !(killer as Tank).playerControlled) return k;
    const src = this.tanks.get(k)?.src;
    return src ? `p:${src}` : k;
  }

  /** Client: our player asks for the ramp of one of the host's boats to drop. */
  onRampRequest(bt: LandingCraft): void {
    this.ev.rr!.push(this.nidOf(bt));
  }

  /** The local player deployed again (a new life for the puppets elsewhere). */
  onDeploy(): void {
    this.life++;
  }

  // ------------------------------------------------------------------------------------------
  // Per frame
  // ------------------------------------------------------------------------------------------
  update(dt: number): void {
    this.now += dt;
    this.borrowing();
    // guns served from a machine that went quiet are free again
    for (const g of this.b.emplaced) if (g.remote && this.now - g.remoteSeen > 1.5) this.freeGun(g);
    this.interpolate(dt);
    this.acc += dt;
    if (this.acc < TICK) return;
    this.acc = 0;
    // borrowers that went quiet (a lost hand-back, a dropped connection): the tank comes home
    for (const nid of [...this.lent.keys()]) {
      const p = this.tanks.get(nid);
      if (!p || this.now - p.seen > LEND_TIMEOUT) this.reclaim(nid);
    }
    const ln = [...this.lent];
    const em = this.ownEmplaced();
    const hs = this.ownHorses();
    if (this.host) this.room.send('snap', { ...this.snapshot(), ln, em, hs });
    else this.room.send('me', { pl: this.playerState(), veh: this.ownVehicles(), tk: this.ownTanks(), ev: this.ev, fb: this.beacon(), ln, em, hs } satisfies Me);
    this.ev = { shots: [], nades: [], booms: [], say: [], kf: [], rel: [], rr: [] };
    // forget players who left
    const t = performance.now();
    for (const [id, last] of this.heard) if (t - last > 12000) this.dropPeer(id);
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      if (this.now - this.corpses[i].at < 40) continue;
      this.b.removeSoldier(this.corpses[i].s);
      this.corpses.splice(i, 1);
    }
  }

  private soldierState(s: Soldier): SoldierState {
    return [this.nidOf(s), s.faction, s.cls, round(s.pos.x), round(s.pos.y), round(s.pos.z), round(s.yaw, 1000), round(s.pitch, 1000),
      (s.alive ? 1 : 0) | (s.stance === 'crouch' ? 2 : 0) | (s.inVehicle ? 4 : 0) | (s.stance === 'prone' ? 8 : 0), s.weapon.spec.id, round(s.vel.x), round(s.vel.z), Math.round(s.injury.health)];
  }

  private playerState(): PlayerState | null {
    const s = this.b.playerSoldier;
    if (!s) return null;
    const v = this.b.playerVehicle;
    const bt = this.b.playerBoat;
    return {
      id: this.room.me, n: this.room.myName, s: this.soldierState(s), l: this.life, r: v && this.b.playerSeat >= 0 ? [this.nidOf(v), this.b.playerSeat] : null,
      bt: bt && bt.seatOf(s) >= 0 ? [this.nidOf(bt), bt.seatOf(s)] : null,
    };
  }

  private beacon(): Beacon | null {
    const b = this.b;
    const p = b.playerPosition();
    if (!p) return null;
    const kind: FriendKind = b.playerSoldier && !b.playerSoldier.inVehicle ? 'foot' : b.playerVehicle ? 'car' : b.playerTank ? 'tank' : b.playerAircraft ? 'air' : 'foot';
    const ride = kind === 'car' ? this.nidOf(b.playerVehicle) : kind === 'tank' ? this.nidOf(b.playerTank) : '';
    return [this.room.myName, b.playerFaction, round(p.x, 10), round(p.y, 10), round(p.z, 10), b.playerAlive ? 1 : 0, kind, ride];
  }

  /** This machine's copy of a vehicle or tank by its network id (a puppet, or one of our own). */
  private rideByNid(nid: string): WheeledVehicle | Tank | null {
    if (!nid) return null;
    if (nid.startsWith('v:')) return this.vehicleByNid(nid);
    if (nid.startsWith('t:')) return this.tanks.get(nid)?.e ?? this.b.tanks.find((t) => this.owns(t) && this.nidOf(t) === nid) ?? null;
    return null;
  }

  /** Real players on the given side (never AI, never this machine's own player), alive ones only. */
  friends(side: Faction): FriendMark[] {
    const out: FriendMark[] = [];
    for (const f of this.friendTracks.values()) {
      if (!f.alive || f.faction !== side) continue;
      // our own vehicles move after the network step: read the vehicle where it is now
      if (f.ride) f.pos.copy(f.ride.pos);
      out.push(f);
    }
    return out;
  }

  private applyBeacon(from: string, fb: Beacon | null | undefined): void {
    if (from === this.room.me) return;
    if (!fb) {
      this.friendTracks.delete(from);
      return;
    }
    const [name, side, x, y, z, alive, kind, rideNid = ''] = fb;
    let f = this.friendTracks.get(from);
    if (!f) {
      f = { id: from, name, faction: side as Faction, pos: new Vector3(x, y, z), tgt: new Vector3(x, y, z), kind, alive: !!alive, top: DEFAULT_TOP[kind] ?? 2.15, ride: null, rideNid };
      this.friendTracks.set(from, f);
    }
    f.name = name;
    f.faction = side as Faction;
    f.kind = kind;
    f.alive = !!alive;
    f.rideNid = rideNid;
    f.tgt.set(x, y, z);
    if (f.pos.distanceTo(f.tgt) > 40) f.pos.copy(f.tgt);
    this.placeFriend(f, 0); // anchor at once; the beacon fallback is smoothed per frame
  }

  /** Puts a friend's nameplate anchor on what this machine shows of him: his body on foot, his vehicle or tank
   *  when he rides; the beacon position (smoothed) only when neither is known here. */
  private placeFriend(f: FriendTrack, k: number): void {
    const ride = f.kind === 'car' || f.kind === 'tank' ? this.rideByNid(f.rideNid) : null;
    f.ride = ride && ride.alive ? ride : null;
    if (f.ride) {
      f.pos.copy(f.ride.pos);
      f.top = rideTop(f.ride);
      return;
    }
    const body = f.kind === 'foot' ? this.soldiers.get(`p:${f.id}`)?.e : undefined;
    if (body && body.alive && !body.inVehicle) {
      f.pos.copy(body.pos);
      f.top = STANCE_TOP[body.stance] ?? STANCE_TOP.stand;
      return;
    }
    f.pos.lerp(f.tgt, k);
    f.top = DEFAULT_TOP[f.kind] ?? 2.15;
  }

  private vehState(v: WheeledVehicle): VehState {
    let mask = 0;
    v.seats.forEach((o, i) => {
      if (o) mask |= 1 << i;
    });
    return [this.nidOf(v), v.spec.id, v.faction, round(v.pos.x), round(v.pos.y), round(v.pos.z), round(v.yaw, 1000), round(v.pitch, 1000), round(v.roll, 1000),
      round(v.drive.speed), round(v.drive.wheel, 1000), v.alive ? 1 : 0, mask];
  }

  /** Tanks simulated here: the host's AI armour, and on any machine the tank its player deployed in (tank battles),
   *  which the other players must see too. */
  private ownTanks(): TankState[] {
    return this.b.tanks.filter((t) => this.owns(t)).map((t) => this.tankState(t));
  }

  private tankState(t: Tank): TankState {
    return [this.nidOf(t), t.spec.id, t.faction, round(t.pos.x), round(t.pos.y), round(t.pos.z),
      round(t.yaw, 1000), round(t.pitch, 1000), round(t.roll, 1000), round(t.turretYaw, 1000), round(t.gunPitch, 1000), t.alive ? 1 : 0, t.playerControlled ? 1 : 0,
      this.handState(t)];
  }

  /** What a tank carries over when someone else takes it: its damage and its ammunition.
   *  [engine, transmission, trackL, trackR, gun, turretRing, ammoRack, fuel, structure, onFire, mg rounds, clip, ammo type,
   *   reload left, ...rounds per ammo type, ...crew health]. */
  private handState(t: Tank): number[] {
    const d = t.damage;
    const r = (v: number): number => round(v, 1000);
    return [r(d.engine), r(d.transmission), r(d.trackL), r(d.trackR), r(d.gun), r(d.turretRing), r(d.ammoRack), r(d.fuel), r(d.structure),
      d.onFire ? 1 : 0, t.mgAmmo, t.clipLeft, t.ammoIndex, round(t.reloadTimer, 10), ...t.ammo, ...d.crew.map(r)];
  }

  private applyHand(t: Tank, h: number[] | undefined): void {
    const d = t.damage;
    if (!h || h.length !== 14 + t.ammo.length + d.crew.length) return;
    [d.engine, d.transmission, d.trackL, d.trackR, d.gun, d.turretRing, d.ammoRack, d.fuel, d.structure] = h;
    d.onFire = !!h[9];
    t.mgAmmo = h[10];
    t.clipLeft = h[11];
    t.ammoIndex = h[12];
    t.reloadTimer = h[13];
    for (let i = 0; i < t.ammo.length; i++) t.ammo[i] = h[14 + i];
    for (let i = 0; i < d.crew.length; i++) d.crew[i] = h[14 + t.ammo.length + i];
  }

  // ------------------------------------------------------------------------------------------
  // Borrowed tanks (see the top of the file)
  // ------------------------------------------------------------------------------------------
  /** Every frame: take over a tank of someone else our player has just climbed into, hand back the ones he left. */
  private borrowing(): void {
    const pt = this.b.playerTank;
    if (pt && pt.remote && pt.alive) {
      const nid = this.nids.get(pt);
      const p = nid ? this.tanks.get(nid) : undefined;
      if (nid && p && p.e === pt && !this.borrowed.has(nid)) {
        pt.remote = false;
        this.applyHand(pt, p.h);
        pt.drive.speed = 0;
        pt.drive.yawRate = 0;
        if (p.tgt.ty !== undefined) pt.turretYaw = p.tgt.ty;
        if (p.tgt.gp !== undefined) pt.gunPitch = p.tgt.gp;
        p.src = this.room.me;
        this.borrowed.add(nid);
      }
    }
    for (const nid of [...this.borrowed]) {
      const p = this.tanks.get(nid);
      if (!p) this.borrowed.delete(nid);
      else if (this.b.playerTank !== p.e) this.giveBack(nid, p);
    }
  }

  /** Our player is out of a borrowed tank (or was never let in): it goes back to its owner. */
  private giveBack(nid: string, p: Puppet<Tank>): void {
    const t = p.e;
    this.borrowed.delete(nid);
    if (!t.remote) this.ev.rel!.push(this.tankState(t));
    t.remote = true;
    t.playerControlled = false;
    t.throttle = 0;
    t.steer = 0;
    t.mgTrigger = false;
    t.occupant = null;
    p.src = ownerOf(nid);
    p.seen = this.now;
    p.tgt = { x: t.pos.x, y: t.pos.y, z: t.pos.z, yaw: t.yaw, pitch: t.pitch, vx: 0, vz: 0, t: this.now, ty: t.turretYaw, gp: t.gunPitch };
  }

  /** Someone else's machine is simulating one of our tanks: lend it (stop our AI, follow his state), unless our own
   *  player is in it or it is lent to someone else already. */
  private lendTank(from: string, st: TankState): void {
    const nid = st[0];
    const to = this.lent.get(nid);
    if (to !== undefined && to !== from) return;
    let p = this.tanks.get(nid);
    if (!p) {
      const t = this.b.tanks.find((x) => this.owns(x) && this.nidOf(x) === nid);
      if (!t || !t.alive || !st[11] || this.b.playerTank === t) return; // our player sits in it: our state says so
      const ai = this.b.tankAI.get(t);
      if (ai) this.lentAI.set(nid, ai.objective);
      this.b.tankAI.delete(t);
      t.remote = true;
      t.throttle = 0;
      t.steer = 0;
      t.mgTrigger = false;
      t.drive.speed = 0;
      t.drive.yawRate = 0;
      p = { e: t, tgt: { x: t.pos.x, y: t.pos.y, z: t.pos.z, yaw: t.yaw, pitch: t.pitch, vx: 0, vz: 0, t: this.now, ty: t.turretYaw, gp: t.gunPitch }, seen: this.now, src: from };
      this.tanks.set(nid, p);
      this.lent.set(nid, from);
    }
    this.followTank(p, st, from);
    // knocked out in his hands: the wreck burns here too, and the loss counts (this machine reports it)
    if (!st[11] && p.e.alive) this.wreck(p.e);
  }

  /** A lent tank was knocked out by its borrower's machine: the owner shows the wreck and reports the loss. */
  private wreck(t: Tank): void {
    t.damage.destroyed = true;
    if (!t.damage.cause) t.damage.cause = 'destroyed';
    t.destroy(null, this.b);
  }

  /** A lent tank comes home: simulated here again, parked where its borrower left it. */
  private reclaim(nid: string, st?: TankState): void {
    const p = this.tanks.get(nid);
    if (p && st) {
      this.followTank(p, st, p.src ?? ''); // still lent here: a dead one stays alive for wreck()
      if (!st[11] && p.e.alive) this.wreck(p.e);
    }
    this.lent.delete(nid);
    const hadAI = this.lentAI.has(nid);
    const objective = this.lentAI.get(nid) ?? null;
    this.lentAI.delete(nid);
    if (!p) return;
    this.tanks.delete(nid);
    const t = p.e;
    const g = p.tgt;
    t.pos.set(g.x, g.y, g.z);
    t.yaw = g.yaw;
    t.pitch = g.pitch;
    if (g.ty !== undefined) t.turretYaw = g.ty;
    if (g.gp !== undefined) t.gunPitch = g.gp;
    this.applyHand(t, p.h);
    t.remote = false;
    t.playerControlled = false;
    t.hasAim = false; // no stale aim point turning the empty turret
    t.occupant = null;
    t.throttle = 0;
    t.steer = 0;
    t.mgTrigger = false;
    t.drive.speed = 0;
    t.drive.yawRate = 0;
    // an AI tank goes back to its crew, heading where it was going (or for the current objective)
    if (hadAI && t.alive && !this.b.tankAI.has(t)) {
      const c = new TankAI(t);
      const zone = this.b.mission.activeCapture?.zone?.def;
      c.objective = objective ?? (zone ? { x: zone.x + (Math.random() - 0.5) * 40, z: zone.z + (Math.random() - 0.5) * 40 } : null);
      this.b.tankAI.set(t, c);
    }
  }

  /** Our player climbed into someone else's tank, but its owner says it is taken (his own player, or another borrower). */
  private yieldTank(nid: string, p: Puppet<Tank>): void {
    if (this.b.playerTank === p.e) {
      p.e.drive.speed = 0;
      this.b.tryExitVehicle();
    }
    p.e.remote = true; // never lent to us: nothing to hand back
    this.giveBack(nid, p);
  }

  // ------------------------------------------------------------------------------------------
  // Emplaced guns
  // ------------------------------------------------------------------------------------------
  private ownEmplaced(): EmState[] {
    const out: EmState[] = [];
    for (const g of this.b.emplaced) {
      if (g.remote || !g.gunner || !this.owns(g.gunner)) continue;
      out.push([g.netIndex, this.nidOf(g.gunner), g.loader ? this.nidOf(g.loader) : '', round(g.wantYaw, 1000), round(g.wantPitch, 1000), g.mech.ammo]);
    }
    return out;
  }

  private applyEmplaced(from: string, list: EmState[] | undefined): void {
    const b = this.b;
    const seen = new Set<number>();
    for (const [i, gn, ln, yaw, pitch, ammo] of list ?? []) {
      const g = b.emplaced[i];
      if (!g) continue;
      if (g.remote && g.remoteFrom !== from && this.now - g.remoteSeen < 1.5) continue; // another machine has it
      if (!g.remote && g.gunner && this.owns(g.gunner)) {
        // both took it at once: the lower room id keeps it; our AI crew always makes way for a player
        if (g.gunner === b.playerSoldier) {
          if (from > this.room.me) continue;
          b.leaveEmplaced();
        }
        g.unmanAll(b);
      }
      seen.add(i);
      g.remote = true;
      g.remoteFrom = from;
      g.remoteSeen = this.now;
      const gs = this.entity(gn), ls = this.entity(ln);
      const gunner = gs?.kind === 'soldier' ? (gs as Soldier) : null;
      const loader = ls?.kind === 'soldier' ? (ls as Soldier) : null;
      if (g.gunner !== gunner || g.loader !== loader) {
        g.unmanAll();
        if (gunner) g.man(gunner, 'gunner');
        if (loader) g.man(loader, 'loader');
      }
      g.wantYaw = yaw;
      g.wantPitch = pitch;
      g.mech.ammo = ammo;
    }
    for (const g of b.emplaced) if (g.remote && g.remoteFrom === from && !seen.has(g.netIndex)) this.freeGun(g);
  }

  private freeGun(g: EmplacedGun): void {
    g.remote = false;
    g.remoteFrom = '';
    g.unmanAll();
  }

  // ------------------------------------------------------------------------------------------
  // Horses
  // ------------------------------------------------------------------------------------------
  private ownHorses(): HorseState[] {
    const out: HorseState[] = [];
    for (const h of this.b.cavalry.horses) {
      if (h.remote) continue;
      out.push([this.nidOf(h), round(h.pos.x), round(h.pos.y), round(h.pos.z), round(h.yaw, 1000), round(h.pitch, 1000), round(h.drive.speed),
        GAITS.indexOf(h.gait), h.alive ? 1 : 0, h.rider ? this.nidOf(h.rider) : '', h.coat]);
    }
    return out;
  }

  private horseByNid(nid: string): Horse | null {
    for (const h of this.b.cavalry.horses) if (this.nids.get(h) === nid || (!this.nids.has(h) && this.nidOf(h) === nid)) return h;
    return null;
  }

  private applyHorses(from: string, list: HorseState[] | undefined): void {
    const b = this.b;
    // the sender lists every horse it simulates: one of its horses missing from the list was cleared away there
    if (list) {
      const listed = new Set(list.map((st) => st[0]));
      for (const [h, src] of [...this.horseSrc]) {
        if (src !== from || !h.remote || listed.has(this.nids.get(h) ?? this.nidOf(h))) continue;
        this.horseSrc.delete(h);
        this.horseTgt.delete(h);
        b.cavalry.remove(h);
      }
    }
    for (const st of list ?? []) {
      const [nid, x, y, z, yaw, pitch, speed, gait, alive, riderNid, coat] = st;
      let h = this.horseByNid(nid);
      if (!h) {
        h = new Horse(undefined, Faction.Poland, coat);
        h.remote = true;
        h.place(x, z, yaw, b);
        if (!alive) h.killRemote();
        b.cavalry.adopt(h);
        this.nids.set(h, nid);
      }
      if (!h.remote) {
        // we simulate it too: settle who keeps it
        const mine = h.rider;
        const theirs = riderNid !== '';
        let yieldIt: boolean;
        if (mine && mine === b.playerSoldier) yieldIt = theirs && from < this.room.me;
        else if (mine) yieldIt = theirs;
        else yieldIt = theirs || from < this.room.me;
        if (!yieldIt) continue;
        if (mine) {
          if (mine === b.playerSoldier) b.dismountHorse();
          if (h.rider === mine) {
            h.rider = null;
            mine.mount = null;
          }
        }
        h.remote = true;
      }
      this.horseSrc.set(h, from);
      const prev = this.horseTgt.get(h);
      if (!prev) h.pos.set(x, y, z);
      this.horseTgt.set(h, { x, y, z, yaw, pitch, vx: -Math.sin(yaw) * speed, vz: -Math.cos(yaw) * speed, t: this.now });
      h.drive.speed = speed;
      h.input.gait = GAITS[gait] ?? 'idle';
      h.input.gallop = false;
      if (!alive && h.alive) h.killRemote();
      // the rider: one of the other machine's soldiers (a puppet here)
      const e = riderNid ? this.entity(riderNid) : null;
      const rider = e && e.kind === 'soldier' && (e as Soldier).remote ? (e as Soldier) : null;
      if (h.rider !== rider) {
        if (h.rider && h.rider.mount === h) h.rider.mount = null;
        h.rider = null;
        if (rider && h.alive) {
          if (rider.mount && rider.mount !== h) rider.mount.rider = null;
          rider.mount = h;
          h.rider = rider;
        }
      }
    }
  }

  private ownVehicles(): VehState[] {
    return this.b.vehicles.filter((v) => this.owns(v)).map((v) => this.vehState(v));
  }

  private snapshot(): Snap {
    const b = this.b;
    const ai = b.soldiers.filter((s) => !s.isPlayer && this.owns(s)).map((s) => this.soldierState(s));
    const tk = this.ownTanks();
    const m = b.mission;
    const ms = {
      tk: [m.tickets[PL], m.tickets[Faction.Germany]], el: round(m.elapsed, 10), tl: round(m.timeLeft, 10), res: m.result,
      ob: m.objectives.map((o) => [o.zone?.owner ?? 0, round(o.zone?.control ?? 0), o.zone?.locked ? 1 : 0, round(o.progress), o.done ? 1 : 0, o.failed ? 1 : 0, o.zone?.contested ? 1 : 0]),
    };
    return { ai, pl: this.playerState(), veh: this.ownVehicles(), tk, ms, ev: this.ev, sc: this.scores, fb: this.beacon(), bt: this.boatStates() };
  }

  // ------------------------------------------------------------------------------------------
  // Landing craft: the host simulates every boat; the others show puppets and pin the men in them
  // ------------------------------------------------------------------------------------------
  private boatStates(): BoatState[] {
    return this.b.boats.filter((bt) => !bt.remote).map((bt) => {
      const men: [number, string][] = [];
      bt.seats.forEach((s, i) => {
        if (s && s.alive) men.push([i, this.nidOf(s)]);
      });
      return [this.nidOf(bt), bt.tag ?? '', round(bt.pos.x), round(bt.pos.y), round(bt.pos.z), round(bt.yaw, 1000), BOAT_PHASES.indexOf(bt.run.phase),
        round(bt.run.ramp, 1000), round(bt.restAngle, 1000), bt.alive ? 1 : 0, round(bt.target.x), round(bt.target.z), men];
    });
  }

  private applyBoats(list: BoatState[] | undefined): void {
    const b = this.b;
    const seen = new Set<string>();
    for (const st of list ?? []) {
      const [nid, lane, x, y, z, yaw, ph, ramp, rest, alive, tx, tz, men] = st;
      seen.add(nid);
      let p = this.boats.get(nid);
      if (!p) {
        const bt = new LandingCraft(Faction.Poland);
        bt.remote = true;
        bt.tag = lane;
        bt.place(x, z, yaw, b.world.terrain.waterLevel);
        bt.pos.y = y;
        b.adoptBoat(bt);
        this.nids.set(bt, nid);
        p = { e: bt, tgt: { x, y, z, yaw, pitch: 0, vx: 0, vz: 0, t: this.now }, seen: this.now };
        this.boats.set(nid, p);
      }
      const bt = p.e;
      const prev = p.tgt, gap = this.now - prev.t;
      const vx = gap > 0.05 && gap < 1 ? (x - prev.x) / gap : 0, vz = gap > 0.05 && gap < 1 ? (z - prev.z) / gap : 0;
      p.tgt = { x, y, z, yaw, pitch: 0, vx: Math.abs(vx) < 10 ? vx : 0, vz: Math.abs(vz) < 10 ? vz : 0, t: this.now };
      p.seen = this.now;
      bt.target.x = tx;
      bt.target.z = tz;
      bt.speed = Math.hypot(p.tgt.vx, p.tgt.vz);
      bt.setState(BOAT_PHASES[ph] ?? 'underway', ramp, rest, !!alive, b);
      // the men in their places: the host's AI and the other players (our own player keeps his own place)
      const want = new Map<number, string>(men);
      for (let i = 0; i < bt.seats.length; i++) {
        const cur = bt.seats[i];
        const id = want.get(i);
        const who = id ? this.entity(id) : null;
        const man = who && who.kind === 'soldier' ? (who as Soldier) : null;
        if (cur && cur === b.playerSoldier) continue;
        if (man === b.playerSoldier && man) {
          // the host has us in another place than we took: go there
          if (bt.seatOf(man) < 0 && b.playerBoat === bt) bt.setSeat(i, man);
          continue;
        }
        bt.setSeat(i, man && man.alive ? man : null);
      }
    }
    for (const [nid, p] of this.boats) {
      if (seen.has(nid)) continue;
      this.boats.delete(nid);
      b.removeBoat(p.e);
    }
  }

  /** Host: a client's player in one of our boats (or out of it). */
  private applyPlayerBoat(s: Soldier, bt: [string, number] | null | undefined): void {
    const b = this.b;
    const cur = s.boat instanceof LandingCraft ? s.boat : null;
    const boat = bt ? b.boats.find((x) => !x.remote && this.nidOf(x) === bt[0]) ?? null : null;
    if (!boat || !boat.alive) {
      if (cur) cur.unboard(s);
      return;
    }
    if (cur && cur !== boat) cur.unboard(s);
    if (boat.seatOf(s) === bt![1]) return;
    // an AI man in the place he took makes room (to a free place, or out over the side of a boat still loading)
    const other = boat.seats[bt![1]];
    if (other && other !== s) {
      const free = boat.seats.findIndex((x) => !x);
      boat.setSeat(bt![1], null);
      if (free >= 0) boat.setSeat(free, other);
    }
    boat.setSeat(bt![1], s);
  }

  // ------------------------------------------------------------------------------------------
  // Receiving
  // ------------------------------------------------------------------------------------------
  private receive(m: RoomMessage): void {
    this.heard.set(m.from, performance.now());
    const ln = (m.d as { ln?: [string, string][] }).ln;
    if (ln && (m.t === 'snap' || m.t === 'me')) {
      // the owner lent a tank we climbed into to someone else first
      for (const [nid, to] of ln) {
        const p = this.tanks.get(nid);
        if (p && to !== this.room.me && this.borrowed.has(nid) && ownerOf(nid) === m.from) this.yieldTank(nid, p);
      }
    }
    if (m.t === 'snap' && !this.host) {
      const s = m.d as Snap;
      this.applyMission(s.ms);
      const seen = new Set<string>();
      for (const st of s.ai) {
        seen.add(st[0]);
        this.upsertSoldier(st, `AI`, 0);
      }
      for (const [id, p] of this.soldiers) if (id.startsWith('s:') && !seen.has(id)) this.removePuppetSoldier(id, p);
      if (s.pl) this.applyPlayer(s.pl);
      this.applyVehicles(m.from, s.veh);
      this.applyTanks(m.from, s.tk);
      this.applyEmplaced(m.from, s.em);
      this.applyHorses(m.from, s.hs);
      this.applyBoats(s.bt);
      this.applyEvents(s.ev, m.from);
      this.scores = s.sc ?? {};
      this.applyBeacon(m.from, s.fb);
      const mine = this.scores[`p:${this.room.me}`];
      if (mine !== undefined) this.b.stats.kills = mine;
    } else if (m.t === 'me') {
      const d = m.d as Me;
      if (d.pl) this.applyPlayer(d.pl);
      this.applyBeacon(m.from, d.fb);
      this.applyVehicles(m.from, d.veh);
      if (d.tk) this.applyTanks(m.from, d.tk);
      this.applyEmplaced(m.from, d.em);
      this.applyHorses(m.from, d.hs);
      this.applyEvents(d.ev, m.from);
      if (this.host && d.ev.died && d.pl) {
        const victim = this.soldiers.get(`p:${d.pl.id}`)?.e;
        const killer = this.entity(d.ev.died.by);
        if (victim) {
          victim.alive = false;
          this.b.reportKill(victim, killer, d.ev.died.how);
        }
      }
    }
  }

  private applyMission(ms: unknown): void {
    const m = this.b.mission;
    const s = ms as { tk: number[]; el: number; tl: number; res: typeof m.result; ob: number[][] };
    m.tickets[PL] = s.tk[0];
    m.tickets[Faction.Germany] = s.tk[1];
    m.elapsed = s.el;
    m.timeLeft = s.tl;
    s.ob.forEach((o, i) => {
      const ob = m.objectives[i];
      if (!ob) return;
      if (ob.zone) {
        ob.zone.owner = o[0] as Faction;
        ob.zone.control = o[1];
        ob.zone.locked = !!o[2];
        ob.zone.contested = !!o[6];
      }
      ob.progress = o[3];
      ob.done = !!o[4];
      ob.failed = !!o[5];
    });
    if (s.res && !m.result) m.result = s.res;
  }

  private applyPlayer(p: PlayerState): void {
    if (p.id === this.room.me) return;
    const nid = `p:${p.id}`;
    const prev = this.lives.get(nid);
    if (prev !== undefined && prev !== p.l) {
      // a new life: the old body stays where it fell
      const old = this.soldiers.get(nid);
      if (old) {
        this.soldiers.delete(nid);
        old.e.alive = false;
        this.corpses.push({ s: old.e, at: this.now });
      }
    }
    this.lives.set(nid, p.l);
    const s = this.upsertSoldier(p.s, p.n, 1, nid);
    if (this.host) this.applyPlayerBoat(s, p.bt);
    // riding: in someone's vehicle seat (ours or a puppet)
    if (p.r) {
      const v = this.vehicleByNid(p.r[0]);
      s.inVehicle = true;
      s.model.root.visible = false;
      if (v) {
        let seats = this.riders.get(v);
        if (!seats) this.riders.set(v, (seats = new Map()));
        seats.set(nid, p.r[1]);
        if (v.seats[p.r[1]] === null || v.seats[p.r[1]] === false) v.seats[p.r[1]] = true;
        s.pos.copy(v.seatWorld(p.r[1]));
      }
    } else {
      for (const [v, seats] of this.riders) {
        const seat = seats.get(nid);
        if (seat === undefined) continue;
        seats.delete(nid);
        if (v.seats[seat] === true) v.seats[seat] = null;
      }
      if (p.s[8] & 4) {
        // inside something that is not a wheeled vehicle (a tank): no body standing where he climbed in
        s.inVehicle = true;
        s.model.root.visible = false;
      } else if (s.inVehicle && s.alive) {
        s.inVehicle = false;
        s.model.root.visible = true;
      }
    }
  }

  private vehicleByNid(nid: string): WheeledVehicle | null {
    const p = this.vehicles.get(nid);
    if (p) return p.e;
    return this.b.vehicles.find((v) => this.owns(v) && this.nidOf(v) === nid) ?? null;
  }

  private upsertSoldier(st: SoldierState, name: string, isPlayerFlag: number, nidOverride?: string): Soldier {
    const nid = nidOverride ?? st[0];
    let p = this.soldiers.get(nid);
    const [, f, cls, x, y, z, yaw, pitch, flags, w, vx, vz] = st;
    if (!p) {
      const s = this.b.spawnPuppet(f as Faction, cls as InfantryClass, new Vector3(x, y, z), yaw, name === 'AI' ? undefined : name);
      this.nids.set(s, nid);
      p = { e: s, tgt: { x, y, z, yaw, pitch, vx, vz, t: this.now }, seen: this.now };
      this.soldiers.set(nid, p);
    }
    const s = p.e;
    p.tgt = { x, y, z, yaw, pitch, vx, vz, t: this.now };
    p.seen = this.now;
    const alive = !!(flags & 1);
    if (!alive && s.alive) {
      s.alive = false;
      s.injury.dead = true;
      s.deathTime = 0;
    } else if (alive && !s.alive && isPlayerFlag) {
      s.alive = true;
      s.injury.dead = false;
    }
    s.setStance(flags & 8 ? 'prone' : flags & 2 ? 'crouch' : 'stand');
    if (!isPlayerFlag && flags & 4) {
      s.inVehicle = true;
      s.model.root.visible = false;
    } else if (!isPlayerFlag && s.inVehicle) {
      s.inVehicle = false;
      s.model.root.visible = true;
    }
    s.injury.health = st[12];
    if (s.weapon.spec.id !== w) {
      try {
        s.weapons = [new WeaponState(findWeapon(w))];
        s.weaponIndex = 0;
        s.inventoryChanged();
      } catch {
        /* unknown weapon id */
      }
    }
    return s;
  }

  private removePuppetSoldier(nid: string, p: Puppet<Soldier>): void {
    this.soldiers.delete(nid);
    if (p.e.alive) this.b.removeSoldier(p.e);
    else this.corpses.push({ s: p.e, at: this.now - 20 });
  }

  private applyVehicles(owner: string, list: VehState[]): void {
    const seen = new Set<string>();
    for (const st of list) {
      const [nid, id, f, x, y, z, yaw, pitch, roll, speed, wheel, alive, mask] = st;
      seen.add(nid);
      let p = this.vehicles.get(nid);
      if (!p) {
        const v = new WheeledVehicle(findWheeled(id), f as Faction);
        v.remote = true;
        v.place(x, z, yaw, this.b);
        this.b.adoptVehicle(v);
        this.nids.set(v, nid);
        p = { e: v, tgt: { x, y, z, yaw, pitch, vx: 0, vz: 0, t: this.now }, seen: this.now };
        this.vehicles.set(nid, p);
      }
      const v = p.e;
      p.tgt = { x, y, z, yaw, pitch, vx: -Math.sin(yaw) * speed, vz: -Math.cos(yaw) * speed, t: this.now };
      p.seen = this.now;
      v.roll = roll;
      v.drive.speed = speed;
      v.drive.wheel = wheel;
      if (!alive && v.alive) v.alive = false;
      // seats the owner has filled (his driver, his AI crew); our own player keeps his seat
      v.seats.forEach((o, i) => {
        if (o !== null && o !== false && o !== true) return;
        v.seats[i] = mask & (1 << i) ? true : null;
      });
    }
    for (const [nid, p] of this.vehicles) {
      if (!nid.startsWith(`v:${owner}:`) || seen.has(nid)) continue;
      if (this.b.playerVehicle === p.e) this.b.leaveVehicle();
      this.b.removeVehicle(p.e);
      this.vehicles.delete(nid);
    }
  }

  private applyTanks(from: string, list: TankState[]): void {
    const seen = new Set<string>();
    for (const st of list) {
      const [nid, id, f, x, , z, yaw, , , , , , manned = 0] = st;
      seen.add(nid);
      if (ownerOf(nid) === this.room.me) {
        this.lendTank(from, st);
        continue;
      }
      let p = this.tanks.get(nid);
      if (!p) {
        const t = new Tank(findTank(id), f as Faction);
        t.remote = true;
        this.b.adoptTank(t, x, z, yaw);
        this.nids.set(t, nid);
        p = { e: t, tgt: { x, y: st[4], z, yaw, pitch: st[7], vx: 0, vz: 0, t: this.now, ty: st[9], gp: st[10] }, seen: this.now, src: from };
        this.tanks.set(nid, p);
      }
      if (this.borrowed.has(nid)) {
        // ours to drive now, unless its owner's player got in first or it was knocked out there before our claim
        // arrived (the owner lends neither): then out we get
        if (from === ownerOf(nid) && (manned || !st[11])) this.yieldTank(nid, p);
        else continue;
      }
      this.followTank(p, st, from);
    }
    // only the tanks this sender simulates can be gone (every player sends his own, the host its AI armour); one
    // someone else has borrowed is still there
    for (const [nid, p] of this.tanks) {
      if (ownerOf(nid) !== from || seen.has(nid) || p.src !== from || this.lent.has(nid) || this.borrowed.has(nid)) continue;
      if (this.b.playerTank === p.e) {
        p.e.drive.speed = 0;
        this.b.tryExitVehicle();
      }
      this.b.removeTank(p.e);
      this.tanks.delete(nid);
    }
  }

  /** A puppet tank follows the latest state from the machine simulating it. */
  private followTank(p: Puppet<Tank>, st: TankState, from: string): void {
    const [, , , x, y, z, yaw, pitch, roll, ty, gp, alive, manned = 0, h] = st;
    const prev = p.tgt;
    const gap = this.now - prev.t;
    // speed over the last interval, to lead the puppet a little (as the other vehicles are)
    const lead = gap > 0.05 && gap < 1 && p.src === from;
    const vx = lead ? (x - prev.x) / gap : 0;
    const vz = lead ? (z - prev.z) / gap : 0;
    p.tgt = { x, y, z, yaw, pitch, vx: Math.abs(vx) < 25 ? vx : 0, vz: Math.abs(vz) < 25 ? vz : 0, t: this.now, ty, gp };
    p.seen = this.now;
    p.src = from;
    if (h) p.h = h;
    // show the owner's damage on our copy, so its health bar and smoke match (values only: the owner simulates it)
    if (h && p.e.remote && this.b.playerTank !== p.e && h.length === 14 + p.e.ammo.length + p.e.damage.crew.length) {
      const d = p.e.damage;
      [d.engine, d.transmission, d.trackL, d.trackR, d.gun, d.turretRing, d.ammoRack, d.fuel, d.structure] = h;
      d.onFire = !!h[9];
      for (let i = 0; i < d.crew.length; i++) d.crew[i] = h[14 + p.e.ammo.length + i];
    }
    p.e.roll = roll;
    if (!alive && p.e.alive && !this.lent.has(st[0])) p.e.alive = false;
    // a tank another player drives cannot be climbed into here (our own seat in a puppet stays ours)
    if (this.b.playerTank !== p.e) p.e.playerControlled = !!manned;
  }

  private applyEvents(ev: Events, from: string): void {
    const b = this.b;
    for (const st of ev.rel ?? []) if (this.lent.get(st[0]) === from) this.reclaim(st[0], st);
    if (this.host) {
      for (const nid of ev.rr ?? []) {
        const bt = b.boats.find((x) => !x.remote && this.nidOf(x) === nid);
        if (bt) bt.openRequested = true;
      }
    }
    for (const [ox, oy, oz, vx, vy, vz, mid, tracer, src, kind] of ev.shots) {
      const source = this.entity(src);
      const origin = new Vector3(ox, oy, oz);
      const velocity = new Vector3(vx, vy, vz);
      try {
        b.projectiles.fire({ origin, velocity, munition: findMunition(mid), source, tracer: !!tracer, ignore: source ? [source] : [] });
      } catch {
        continue;
      }
      if (kind) {
        audio.shot(kind as ShotKind, origin);
        b.effects.muzzleFlash(origin, velocity.clone().normalize(), kind === 'pistol' ? 0.6 : kind === 'tankGun' ? 3 : 1, false);
      }
    }
    for (const [x, y, z, vx, vy, vz, gid, src] of ev.nades) {
      const source = this.entity(src);
      if (!source) continue;
      b.grenades.throw(new Vector3(x, y, z), new Vector3(vx, vy, vz), findGrenade(gid), source);
    }
    for (const [x, y, z, kg] of ev.booms ?? []) b.explode(new Vector3(x, y, z), kg, null);
    for (const [from, text] of ev.say ?? []) b.say(from, text);
    for (const text of ev.kf ?? []) {
      b.kills.push({ time: b.time, text, player: text.includes(this.room.myName) });
      if (b.kills.length > 8) b.kills.shift();
    }
  }

  // ------------------------------------------------------------------------------------------
  // Puppet motion: follow the latest state, extrapolated a little along its velocity
  // ------------------------------------------------------------------------------------------
  private interpolate(dt: number): void {
    const k = 1 - Math.exp(-dt * 10);
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    for (const p of this.soldiers.values()) {
      const s = p.e, t = p.tgt;
      if (!s.alive || s.inVehicle || s.mount || s.boat) continue; // a rider sits where his horse (or boat) is
      const age = Math.min(0.25, this.now - t.t);
      const px = t.x + t.vx * age, pz = t.z + t.vz * age;
      s.pos.x += (px - s.pos.x) * k;
      s.pos.z += (pz - s.pos.z) * k;
      s.pos.y += (t.y - s.pos.y) * k;
      s.vel.set(t.vx, 0, t.vz);
      s.yaw += wrap(t.yaw - s.yaw) * k;
      s.pitch += (t.pitch - s.pitch) * k;
    }
    for (const p of this.vehicles.values()) {
      const v = p.e, t = p.tgt;
      const age = Math.min(0.25, this.now - t.t);
      const px = t.x + t.vx * age, pz = t.z + t.vz * age;
      if (Math.hypot(px - v.pos.x, pz - v.pos.z) > 15) v.pos.set(px, t.y, pz);
      v.pos.x += (px - v.pos.x) * k;
      v.pos.z += (pz - v.pos.z) * k;
      v.pos.y += (t.y - v.pos.y) * k;
      v.yaw += wrap(t.yaw - v.yaw) * k;
      v.pitch += (t.pitch - v.pitch) * k;
    }
    for (const p of this.tanks.values()) {
      const v = p.e, t = p.tgt;
      if (!v.remote) continue; // a borrowed tank our player drives
      const age = Math.min(0.25, this.now - t.t);
      const px = t.x + t.vx * age, pz = t.z + t.vz * age;
      if (Math.hypot(px - v.pos.x, pz - v.pos.z) > 15) v.pos.set(px, t.y, pz);
      v.pos.x += (px - v.pos.x) * k;
      v.pos.z += (pz - v.pos.z) * k;
      v.pos.y += (t.y - v.pos.y) * k;
      v.yaw += wrap(t.yaw - v.yaw) * k;
      v.pitch += (t.pitch - v.pitch) * k;
      if (t.ty !== undefined) v.turretYaw += wrap(t.ty - v.turretYaw) * k;
      if (t.gp !== undefined) v.gunPitch += (t.gp - v.gunPitch) * k;
    }
    for (const p of this.boats.values()) {
      const v = p.e, t = p.tgt;
      const age = Math.min(0.25, this.now - t.t);
      const px = t.x + t.vx * age, pz = t.z + t.vz * age;
      if (Math.hypot(px - v.pos.x, pz - v.pos.z) > 15) v.pos.set(px, t.y, pz);
      v.pos.x += (px - v.pos.x) * k;
      v.pos.z += (pz - v.pos.z) * k;
      v.yaw += wrap(t.yaw - v.yaw) * k;
      // afloat, the swell is made here (the host's heave and pitch at five snapshots a second would jerk)
      const sw = v.bob(this.now);
      const afloat = v.alive && !v.grounded;
      v.pos.y += ((afloat ? this.b.world.terrain.waterLevel - 0.8 + sw.heave : t.y) - v.pos.y) * (afloat ? 1 : k);
      v.pitch = sw.pitch;
      v.roll = sw.roll;
    }
    for (const [h, t] of this.horseTgt) {
      if (!h.remote || !h.alive) continue;
      const age = Math.min(0.25, this.now - t.t);
      const px = t.x + t.vx * age, pz = t.z + t.vz * age;
      if (Math.hypot(px - h.pos.x, pz - h.pos.z) > 15) h.pos.set(px, t.y, pz);
      h.pos.x += (px - h.pos.x) * k;
      h.pos.z += (pz - h.pos.z) * k;
      h.pos.y += (t.y - h.pos.y) * k;
      h.yaw += wrap(t.yaw - h.yaw) * k;
      h.pitch += (t.pitch - h.pitch) * k;
    }
    // after the puppets have moved: the nameplates sit on them
    for (const f of this.friendTracks.values()) this.placeFriend(f, k);
  }

  // ------------------------------------------------------------------------------------------
  private peersChanged(): void {
    const present = new Set(this.room.players.keys());
    for (const id of [...this.heard.keys()]) if (!present.has(id)) this.dropPeer(id);
  }

  private dropPeer(id: string): void {
    this.heard.delete(id);
    this.friendTracks.delete(id);
    const nid = `p:${id}`;
    for (const g of this.b.emplaced) if (g.remote && g.remoteFrom === id) this.freeGun(g);
    for (const [v, seats] of this.riders) {
      const seat = seats.get(nid);
      if (seat === undefined) continue;
      seats.delete(nid);
      if (v.seats[seat] === true) v.seats[seat] = null;
    }
    const p = this.soldiers.get(nid);
    if (p) {
      this.soldiers.delete(nid);
      this.b.removeSoldier(p.e);
    }
    for (const [vid, vp] of this.vehicles) {
      if (!vid.startsWith(`v:${id}:`)) continue;
      if (this.b.playerVehicle === vp.e) this.b.leaveVehicle();
      this.b.removeVehicle(vp.e);
      this.vehicles.delete(vid);
    }
    // horses he simulated: the host looks after them again (his riders' puppets are gone with him)
    for (const [h, src] of [...this.horseSrc]) {
      if (src !== id) continue;
      this.horseSrc.delete(h);
      // a horse we took over (mounted) is ours already: leave it and its rider alone
      if (!h.remote) {
        this.horseTgt.delete(h);
        continue;
      }
      if (!this.host) continue;
      this.horseTgt.delete(h);
      if (h.rider) {
        h.rider.mount = null;
        h.rider = null;
      }
      h.remote = false;
      h.drive.speed = 0;
    }
    // our tanks he had borrowed come home
    for (const [nid, to] of [...this.lent]) if (to === id) this.reclaim(nid);
    for (const [tid, tp] of this.tanks) {
      if (!tid.startsWith(`t:${id}:`)) continue;
      if (this.b.playerTank === tp.e) {
        tp.e.drive.speed = 0;
        this.b.tryExitVehicle();
      }
      this.borrowed.delete(tid);
      this.b.removeTank(tp.e);
      this.tanks.delete(tid);
    }
    if (!this.host && this.room.host?.id === undefined && this.hostLeftAt < 0) {
      this.hostLeftAt = this.now;
      this.b.say('Radio', 'The host has left the game. The battle ends in a few seconds.');
    }
  }
}
