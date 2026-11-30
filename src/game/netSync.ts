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
import { Vector3 } from 'three';
import { audio, ShotKind } from '../core/audio';
import { Faction, findMunition } from '../sim/ballistics';
import { findGrenade, findWeapon, InfantryClass } from '../sim/infantry';
import { findTank } from '../sim/armor';
import { findWheeled } from '../sim/vehicles';
import { Soldier } from '../entities/soldier';
import { Tank } from '../entities/tank';
import { WheeledVehicle } from '../entities/vehicle';
import { WeaponState } from '../entities/weapon';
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
type TankState = [string, string, number, number, number, number, number, number, number, number, number, number, number?];
interface PlayerState { id: string; n: string; s: SoldierState; l: number; r: [string, number] | null }
interface Events { shots: Shot[]; nades: Nade[]; booms?: Boom[]; say?: [string, string][]; kf?: string[]; died?: { by: string; how: string } }
/** Where a player is, whatever he is in (on foot, in a car, a tank or an aircraft), for the friend nameplates:
 *  [name, side, x, y, z, alive, kind, ride]. Sent even when there is no soldier (tank and air missions). `ride` is the
 *  network id of the vehicle or tank he sits in ('' on foot): every machine pins the name to its own copy of that
 *  vehicle, so it sits on the vehicle you see instead of trailing behind it at the beacon rate. */
type Beacon = [string, number, number, number, number, number, FriendKind, string?];
interface Snap { ai: SoldierState[]; pl: PlayerState | null; veh: VehState[]; tk: TankState[]; ms: unknown; ev: Events; sc: Record<string, number>; fb?: Beacon | null }
interface Me { pl: PlayerState | null; veh: VehState[]; tk?: TankState[]; ev: Events; fb?: Beacon | null }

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

interface Target { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vz: number; t: number }
interface Puppet<T> { e: T; tgt: Target; seen: number }

const round = (v: number, k = 100): number => Math.round(v * k) / k;
const KIND: Record<string, ShotKind> = { rifle: 'rifle', sniper: 'rifle', pistol: 'pistol', smg: 'smg', lmg: 'mg', mg: 'mg', atRifle: 'atRifle' };

export class NetSync {
  readonly host: boolean;
  private acc = 0;
  private now = 0;
  private ev: Events = { shots: [], nades: [], booms: [], say: [], kf: [] };
  private readonly soldiers = new Map<string, Puppet<Soldier>>();
  private readonly vehicles = new Map<string, Puppet<WheeledVehicle>>();
  private readonly tanks = new Map<string, Puppet<Tank>>();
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
    else id = `x:${me}:${c.id}`;
    this.nids.set(c, id);
    return id;
  }

  private entity(nid: string): Combatant | null {
    if (!nid) return null;
    if (nid === `p:${this.room.me}`) return this.b.playerSoldier;
    return this.soldiers.get(nid)?.e ?? this.vehicles.get(nid)?.e ?? this.tanks.get(nid)?.e ?? null;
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
    if (src?.kind === 'soldier') kind = KIND[(src as Soldier).weapon.spec.category] ?? 'rifle';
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
      const k = this.nidOf(killer);
      if (killer && killer.faction !== victim.faction && k.startsWith('p:')) this.scores[k] = (this.scores[k] ?? 0) + 1;
    } else if (victim === this.b.playerSoldier) {
      this.ev.died = { by: this.nidOf(killer), how };
    }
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
    this.interpolate(dt);
    this.acc += dt;
    if (this.acc < TICK) return;
    this.acc = 0;
    if (this.host) this.room.send('snap', this.snapshot());
    else this.room.send('me', { pl: this.playerState(), veh: this.ownVehicles(), tk: this.ownTanks(), ev: this.ev, fb: this.beacon() } satisfies Me);
    this.ev = { shots: [], nades: [], booms: [], say: [], kf: [] };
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
    return { id: this.room.me, n: this.room.myName, s: this.soldierState(s), l: this.life, r: v && this.b.playerSeat >= 0 ? [this.nidOf(v), this.b.playerSeat] : null };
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
    return this.b.tanks.filter((t) => this.owns(t)).map((t) => [this.nidOf(t), t.spec.id, t.faction, round(t.pos.x), round(t.pos.y), round(t.pos.z),
      round(t.yaw, 1000), round(t.pitch, 1000), round(t.roll, 1000), round(t.turretYaw, 1000), round(t.gunPitch, 1000), t.alive ? 1 : 0, t.playerControlled ? 1 : 0]);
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
    return { ai, pl: this.playerState(), veh: this.ownVehicles(), tk, ms, ev: this.ev, sc: this.scores, fb: this.beacon() };
  }

  // ------------------------------------------------------------------------------------------
  // Receiving
  // ------------------------------------------------------------------------------------------
  private receive(m: RoomMessage): void {
    this.heard.set(m.from, performance.now());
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
      this.applyEvents(s.ev);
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
      this.applyEvents(d.ev);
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

  private applyTanks(owner: string, list: TankState[]): void {
    const seen = new Set<string>();
    for (const st of list) {
      const [nid, id, f, x, y, z, yaw, pitch, roll, ty, gp, alive, manned = 0] = st;
      seen.add(nid);
      let p = this.tanks.get(nid);
      if (!p) {
        const t = new Tank(findTank(id), f as Faction);
        t.remote = true;
        this.b.adoptTank(t, x, z, yaw);
        this.nids.set(t, nid);
        p = { e: t, tgt: { x, y, z, yaw, pitch, vx: 0, vz: 0, t: this.now }, seen: this.now };
        this.tanks.set(nid, p);
      }
      p.tgt = { x, y, z, yaw, pitch, vx: 0, vz: 0, t: this.now };
      p.seen = this.now;
      p.e.roll = roll;
      p.e.turretYaw = ty;
      p.e.gunPitch = gp;
      if (!alive && p.e.alive) p.e.alive = false;
      // a tank another player drives cannot be climbed into here (our own seat in a puppet stays ours)
      if (this.b.playerTank !== p.e) p.e.playerControlled = !!manned;
    }
    // only this sender's tanks can be gone (every player sends his own, the host its AI armour)
    for (const [nid, p] of this.tanks) {
      if (!nid.startsWith(`t:${owner}:`) || seen.has(nid)) continue;
      if (this.b.playerTank === p.e) this.b.tryExitVehicle();
      this.b.removeTank(p.e);
      this.tanks.delete(nid);
    }
  }

  private applyEvents(ev: Events): void {
    const b = this.b;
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
      if (!s.alive || s.inVehicle) continue;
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
      v.pos.x += (t.x - v.pos.x) * k;
      v.pos.z += (t.z - v.pos.z) * k;
      v.pos.y += (t.y - v.pos.y) * k;
      v.yaw += wrap(t.yaw - v.yaw) * k;
      v.pitch += (t.pitch - v.pitch) * k;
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
    for (const [tid, tp] of this.tanks) {
      if (!tid.startsWith(`t:${id}:`)) continue;
      if (this.b.playerTank === tp.e) this.b.tryExitVehicle();
      this.b.removeTank(tp.e);
      this.tanks.delete(tid);
    }
    if (!this.host && this.room.host?.id === undefined && this.hostLeftAt < 0) {
      this.hostLeftAt = this.now;
      this.b.say('Radio', 'The host has left the game. The battle ends in a few seconds.');
    }
  }
}
