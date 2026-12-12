// In-game HUD drawn on a 2D canvas: compass, objectives with world markers, health/ammo, crosshair,
// hit markers, kill feed, aircraft instruments, tank sight and module status.
import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, compassHeadingDeg, DEG, pitchDeg, bankDeg } from '../core/math';
import { keyName, settings } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { canDrive, canFire, crewAlive, moduleStates, tankHealth, tankStatus, type ModuleState } from '../sim/armor';
import type { Battle } from '../game/battle';
import type { PlayerController } from '../game/player';
import type { Soldier } from '../entities/soldier';
import type { Combatant } from '../entities/types';
import type { Tank } from '../entities/tank';
import { rangeLabel, type WeaponState } from '../entities/weapon';
import type { KillEvent } from '../game/battle';
import { sideLabel, sideName } from '../sim/nations';
import { findGrenade, rankName } from '../sim/infantry';

import { drawGunsight } from './gunsight';
import { drawEmplacedHud } from './emplacedHud';

/** Short HUD names of the grenades. */
const GRENADE_LABEL: Record<string, string> = {
  stg24: 'Stg. 24', wz24: 'wz. 24', wz33: 'wz. 33', mk2: 'Mk 2', f1: 'F-1', rgd33: 'RGD-33', type97: 'Type 97', type99_mine: 'Type 99 mine', no36: 'No. 36', geballte_ladung: 'Geballte Ladung', wiazka_wz33: 'Wiązka wz. 33',
};

const FONT = '"Courier New", Courier, monospace';
const INK = 'rgba(236, 228, 204, 0.95)';
const DIM = 'rgba(236, 228, 204, 0.55)';
const PL_COL = '#d9d4c7';
const DE_COL = '#9aa59a';
const RED = '#c8433a';
const GOLD = '#f0d38a';
/** Real players on our side (online): names and edge markers. */
const FRIEND = '#8fc8ff';

/** One enemy the player put out of action, shown at the bottom centre. */
interface KillNotice {
  time: number;
  title: string;
  name: string;
  detail: string;
  icon: 'rifle' | 'head' | 'blast' | 'tank' | 'plane';
}

/** A hit the player took: where it came from, for the red direction marks. */
interface DamageMark {
  time: number;
  dir: Vector3;
  dmg: number;
}

export class Hud {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  fps = 0;
  private readonly seenKills = new WeakSet<KillEvent>();
  private readonly notices: KillNotice[] = [];
  private lastKillAt = -99;
  private killBattle: Battle | null = null;
  /** Health bar: the health shown a moment ago (the lost part drains away in red), the hit flash. */
  private shownHealth = -1;
  private lagHealth = -1;
  private flash = 0;
  private flashTime = -99;
  private hurtSoldier: Soldier | null = null;
  private readonly marks: DamageMark[] = [];
  private lastMarkTime = -99;
  private lastDrawTime = -1;
  /** Screen boxes of the world labels drawn this frame (friend nameplates, objective markers): a label that
   *  would land on one already placed is moved clear of it, so two labels never print over each other. */
  private readonly labelBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('2D canvas unavailable');
    this.g = g;
  }

  resize(w: number, h: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  clear(): void {
    this.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.g.clearRect(0, 0, this.w, this.h);
  }

  private text(t: string, x: number, y: number, size = 14, color = INK, align: CanvasTextAlign = 'left', bold = false): void {
    const g = this.g;
    g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillText(t, x + 1, y + 1);
    g.fillStyle = color;
    g.fillText(t, x, y);
  }

  private bar(x: number, y: number, w: number, h: number, frac: number, color: string): void {
    const g = this.g;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(x, y, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, w * clamp(frac, 0, 1), h);
    g.strokeStyle = DIM;
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  private measure(t: string, size: number, bold = false): number {
    this.g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
    return this.g.measureText(t).width;
  }

  /** Reserves a screen box for a world label whose wanted box is (x0, y0, w, h). If it overlaps a label
   *  already placed this frame it is moved just above or just below the blocking one, whichever is the
   *  smaller move that stays on screen (`dirs` limits the choice; an up-only label stacks upward). Returns
   *  the vertical shift. */
  private placeLabel(x0: number, y0: number, w: number, h: number, dirs: readonly (1 | -1)[] = [1, -1]): number {
    const clash = (y: number) => this.labelBoxes.find((b) => x0 < b.x1 && x0 + w > b.x0 && y < b.y1 && y + h > b.y0);
    let best = 0;
    if (clash(y0)) {
      let bestCost = Infinity;
      for (const dir of dirs) {
        let y = y0;
        for (let i = 0; i < 10; i++) {
          const hit = clash(y);
          if (!hit) break;
          y = dir > 0 ? hit.y1 + 2 : hit.y0 - 2 - h;
        }
        const off = y < 56 || y + h > this.h - 30 || clash(y);
        const cost = Math.abs(y - y0) + (off ? 1e5 : 0);
        if (cost < bestCost) {
          bestCost = cost;
          best = y - y0;
        }
      }
    }
    this.labelBoxes.push({ x0, y0: y0 + best, x1: x0 + w, y1: y0 + best + h });
    return best;
  }

  /** Thin line from a label moved off its point back to that point, so it still shows what it names. */
  private leader(x: number, y: number, tx: number, ty: number, color: string): void {
    const g = this.g;
    g.save();
    g.strokeStyle = color;
    g.globalAlpha *= 0.7;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(tx, ty);
    g.stroke();
    g.restore();
  }

  private project(p: Vector3, cam: PerspectiveCamera): { x: number; y: number; behind: boolean } {
    const v = p.clone().project(cam);
    const behind = v.z > 1;
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, behind };
  }

  draw(b: Battle, pc: PlayerController, cam: PerspectiveCamera): void {
    this.clear();
    const g = this.g;
    const W = this.w, H = this.h;
    this.collectKills(b);
    this.trackHealth(b);
    if (b.net) {
      const r = b.net.room;
      this.text(`ONLINE  ${r.code}  ·  ${r.players.size} player${r.players.size === 1 ? '' : 's'}${r.isHost ? '  ·  HOST' : ''}`, 20, 22, 11, '#cfe3b0', 'left', true);
    }
    // Looking through the tank's telescope: no compass, objective strip or world markers over the optic.
    const sight = (pc.sighting && !!b.playerTank && !(b.playerSoldier && !b.playerSoldier.inVehicle)) || (pc.gunSight && !!b.playerGun);
    // Compass
    const fwd = cam.getWorldDirection(new Vector3());
    const heading = compassHeadingDeg(fwd.clone().setY(0).normalize());
    if (!sight) g.fillStyle = 'rgba(0,0,0,0.35)';
    if (!sight) g.fillRect(W / 2 - 220, 10, 440, 26);
    for (let d = -110; d <= 110 && !sight; d += 5) {
      const hd = Math.round((heading + d) / 5) * 5;
      const x = W / 2 + (hd - heading) * 2;
      if (x < W / 2 - 215 || x > W / 2 + 215) continue;
      const n = ((hd % 360) + 360) % 360;
      g.fillStyle = DIM;
      g.fillRect(x, 12, 1, n % 15 === 0 ? 8 : 4);
      if (n % 45 === 0) this.text(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][n / 45], x, 28, 12, INK, 'center', true);
    }
    if (!sight) {
      this.text(`${Math.round(heading).toString().padStart(3, '0')}`, W / 2, 46, 12, INK, 'center');
      // Friend nameplates are placed first (they mark a moving person); an objective label that would
      // land on one is moved clear of it.
      this.labelBoxes.length = 0;
      this.friendNames(b, cam);
      this.tankBars(b, cam);
      this.objectives(b, cam);
    }
    this.killFeed(b);
    // The radio log would run across the optic field.
    if (!sight) this.radioLog(b);
    if (b.playerSoldier && !b.playerSoldier.inVehicle) this.infantry(b, pc);
    else if (b.playerVehicle) this.vehicleHud(b, pc);
    else if (b.playerTank) this.tankHud(b, pc);
    else if (b.playerAircraft) this.airHud(b, pc, cam);

    this.damageFlash(b);
    this.hitMarker(b);
    // The kill notices stack upward from the bottom centre but stop short of the F / H prompts.
    const promptBottom = pc.interaction || pc.healOption ? H * 0.66 + 16 + (pc.interaction && pc.healOption ? 38 : 0) : H * 0.45;
    this.killNotices(b, promptBottom + 8);
    if (b.time - b.hitTextTime < 1.6 && b.hitText) this.text(b.hitText.toUpperCase(), W / 2, H / 2 + 60, 16, '#f0d38a', 'center', true);
    if (pc.interactHint && !sight) this.text(pc.interactHint, W / 2, H * 0.68, 15, INK, 'center', true);
    if (pc.rideHint && !sight && !pc.binocularView) this.text(pc.rideHint, W / 2, H * 0.72, 13, INK, 'center', true);
    if (pc.interaction) this.prompt(keyName('interact'), pc.interaction.label, pc.interaction.enabled, pc.interaction.reason, H * 0.66);
    if (pc.healOption) this.prompt(keyName('heal'), pc.healOption.label, pc.healOption.enabled, pc.healOption.reason, H * 0.66 + (pc.interaction ? 38 : 0));
    if (settings.showFps) this.text(`${this.fps.toFixed(0)} FPS  ${b.projectiles.count} proj`, W - 10, H - 14, 12, DIM, 'right');
  }

  // ---------------------------------------------------------------------------------------------
  // Kills by the player: hit marker at the crosshair, notices at the bottom centre
  // ---------------------------------------------------------------------------------------------
  private collectKills(b: Battle): void {
    if (this.killBattle !== b) {
      this.killBattle = b;
      this.notices.length = 0;
      this.lastKillAt = -99;
      this.hurtSoldier = null;
      this.marks.length = 0;
      this.lastDrawTime = -1;
    }
    const mine = [b.playerSoldier, b.playerTank, b.playerAircraft, b.playerVehicle].filter((c): c is NonNullable<typeof c> => !!c);
    for (const k of b.kills) {
      if (this.seenKills.has(k)) continue;
      this.seenKills.add(k);
      if (!k.player || b.time - k.time > 1) continue;
      for (const c of mine) {
        // Battle.reportKill writes "<killer> (<side>)  →  <victim>  [<how>]".
        const prefix = `${c.name} (${sideName(c.faction)})  →  `;
        if (!k.text.startsWith(prefix)) continue;
        const rest = k.text.slice(prefix.length);
        const cut = rest.lastIndexOf('  [');
        this.addNotice(b, c, cut >= 0 ? rest.slice(0, cut) : rest, cut >= 0 ? rest.slice(cut + 3, -1) : '', k.time);
        break;
      }
    }
    while (this.notices.length && b.time - this.notices[0].time > 4.6) this.notices.shift();
  }

  private addNotice(b: Battle, killer: Combatant, victimName: string, how: string, time: number): void {
    const pp = b.playerPosition() ?? killer.center;
    let victim: Combatant | null = null;
    let best = Infinity;
    const pools: Combatant[][] = [b.soldiers, b.tanks, b.vehicles, b.aircraft, b.aaGuns];
    for (const pool of pools) {
      for (const c of pool) {
        if (c.alive || c.name !== victimName) continue;
        const d = c.center.distanceTo(pp);
        if (d < best) {
          best = d;
          victim = c;
        }
      }
    }
    if (victim && victim.faction === killer.faction) return; // own side: not a kill
    const dist = victim ? `${Math.round(best)} m` : '';
    const weapon = this.killWeapon(b, killer, how);
    const HOW = how.toUpperCase();
    let n: KillNotice;
    if (!victim || victim.kind === 'soldier') {
      const s = victim as Soldier | null;
      const rank = s ? rankName(s.faction, s.cls) : '';
      const icon = how === 'headshot' ? 'head' : how === 'explosion' ? 'blast' : 'rifle';
      const tag = how === 'headshot' ? 'HEADSHOT' : how === 'explosion' ? 'EXPLOSION' : how === 'shot' ? '' : HOW;
      n = { time, title: 'ELIMINATED', name: `${rank} ${victimName}`.trim().toUpperCase(), detail: [weapon, tag, dist].filter(Boolean).join('  ·  '), icon };
    } else if (victim.kind === 'tank') {
      n = { time, title: 'TANK DESTROYED', name: victim.name.toUpperCase(), detail: [weapon, HOW, dist].filter(Boolean).join('  ·  '), icon: 'tank' };
    } else if (victim.kind === 'aircraft') {
      n = { time, title: 'AIRCRAFT DOWN', name: victim.name.toUpperCase(), detail: [weapon, dist].filter(Boolean).join('  ·  '), icon: 'plane' };
    } else {
      const gun = victim.kind === 'emplacement';
      n = { time, title: gun ? 'GUN POSITION DESTROYED' : 'VEHICLE DESTROYED', name: victim.name.toUpperCase(), detail: [weapon, HOW, dist].filter(Boolean).join('  ·  '), icon: gun ? 'blast' : 'tank' };
    }
    this.notices.push(n);
    if (this.notices.length > 6) this.notices.shift();
    this.lastKillAt = b.time;
  }

  /** The weapon that did it, as far as the kill report tells. */
  private killWeapon(b: Battle, killer: Combatant, how: string): string {
    const t = b.playerTank;
    if (t && killer === t) {
      if (how === 'shot' || how === 'headshot' || !t.spec.gunName) return t.mg.name;
      return t.currentMunition?.name ?? t.spec.gunName;
    }
    const s = b.playerSoldier;
    if (s && killer === s) {
      if (b.playerGun && how !== 'explosion') return b.playerGun.spec.name;
      if (how === 'explosion') return s.lastBlastWeapon || findGrenade(s.grenadeId).name;
      return s.weapon.spec.name;
    }
    const v = b.playerVehicle;
    if (v && killer === v) return how === 'run over' ? v.spec.name : '';
    return '';
  }

  private hitMarker(b: Battle): void {
    const kill = b.time - this.lastKillAt < 0.45;
    if (b.hitMarker <= 0 && !kill) return;
    const g = this.g;
    const W = this.w, H = this.h;
    const a = kill ? 1 - (b.time - this.lastKillAt) / 0.45 : Math.min(1, b.hitMarker * 5);
    const r0 = kill ? 7 : 6, r1 = kill ? 17 : 12;
    g.lineCap = 'round';
    for (const pass of [0, 1]) {
      g.lineWidth = pass === 0 ? (kill ? 5 : 4) : kill ? 2.6 : 2;
      g.strokeStyle = pass === 0 ? `rgba(0,0,0,${0.55 * a})` : kill ? `rgba(214,52,40,${a})` : b.hitArmour ? `rgba(150,152,150,${a})` : `rgba(245,240,225,${a})`;
      g.beginPath();
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.moveTo(W / 2 + dx * r0, H / 2 + dy * r0);
        g.lineTo(W / 2 + dx * r1, H / 2 + dy * r1);
      }
      g.stroke();
    }
    g.lineCap = 'butt';
    g.lineWidth = 1;
  }

  private killNotices(b: Battle, minTop: number): void {
    if (!this.notices.length) return;
    const g = this.g;
    const W = this.w, H = this.h;
    const base = Math.max(H * 0.8, H - 150);
    const pw = Math.min(460, W - 40), ph = 42;
    // As many as fit below minTop (at least the newest one).
    const room = Math.floor((base - ph / 2 - minTop) / (ph + 6)) + 1;
    const shown = this.notices.slice(-clamp(room, 1, 4));
    // Several kills in quick succession: a count above the stack.
    const burst = this.notices.filter((n) => b.time - n.time < 4).length;
    let top = base;
    shown.forEach((n, i) => {
      const age = b.time - n.time;
      const inA = Math.min(1, age / 0.18);
      const outA = age > 3.6 ? Math.max(0, 1 - (age - 3.6) / 0.8) : 1;
      const a = inA * outA;
      if (a <= 0) return;
      const y = base - (shown.length - 1 - i) * (ph + 6) + (1 - inA) * 14;
      top = Math.min(top, y);
      const x = W / 2 - pw / 2;
      g.globalAlpha = a;
      g.fillStyle = 'rgba(16,16,12,0.7)';
      g.fillRect(x, y - ph / 2, pw, ph);
      g.strokeStyle = 'rgba(240,211,138,0.45)';
      g.strokeRect(x + 0.5, y - ph / 2 + 0.5, pw - 1, ph - 1);
      g.fillStyle = n.icon === 'head' ? RED : GOLD;
      g.fillRect(x, y - ph / 2, 4, ph);
      this.killIcon(n.icon, x + 30, y);
      g.font = `bold 12px ${FONT}`;
      const tw = g.measureText(n.title).width;
      this.text(n.title, x + 58, y - 8, 12, n.icon === 'head' ? '#e8806f' : GOLD, 'left', true);
      this.text(n.name, x + 58 + tw + 10, y - 8, 15, INK, 'left', true);
      this.text(n.detail, x + 58, y + 11, 11, DIM);
      g.globalAlpha = 1;
    });
    if (burst >= 2 && top - ph / 2 - 20 > minTop) {
      const newest = this.notices[this.notices.length - 1];
      const age = b.time - newest.time;
      g.globalAlpha = age > 3.6 ? Math.max(0, 1 - (age - 3.6) / 0.8) : 1;
      this.text(`${burst} ENEMIES OUT OF ACTION`, W / 2, top - ph / 2 - 12, 13, GOLD, 'center', true);
      g.globalAlpha = 1;
    }
  }

  private killIcon(kind: KillNotice['icon'], cx: number, cy: number): void {
    const g = this.g;
    g.fillStyle = 'rgba(236,228,204,0.9)';
    g.strokeStyle = 'rgba(236,228,204,0.9)';
    g.lineWidth = 2;
    if (kind === 'rifle') this.iconGun(cx, cy, 'rifle');
    else if (kind === 'head') {
      g.strokeStyle = '#e8806f';
      g.beginPath();
      g.arc(cx, cy, 9, 0, Math.PI * 2);
      g.moveTo(cx - 14, cy); g.lineTo(cx - 4, cy);
      g.moveTo(cx + 4, cy); g.lineTo(cx + 14, cy);
      g.moveTo(cx, cy - 14); g.lineTo(cx, cy - 4);
      g.moveTo(cx, cy + 4); g.lineTo(cx, cy + 14);
      g.stroke();
    } else if (kind === 'blast') {
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const r = i % 2 ? 5 : 13;
        const a = (i / 16) * Math.PI * 2;
        if (i === 0) g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        else g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
    } else if (kind === 'tank') {
      g.fillRect(cx - 14, cy, 26, 7);
      g.fillRect(cx - 7, cy - 6, 12, 6);
      g.fillRect(cx + 5, cy - 4, 11, 2);
      g.fillStyle = 'rgba(16,16,12,0.9)';
      for (let i = 0; i < 4; i++) g.fillRect(cx - 11 + i * 6, cy + 3, 3, 3);
    } else {
      g.fillRect(cx - 14, cy - 1.5, 28, 3);
      g.fillRect(cx - 2, cy - 10, 4, 20);
      g.fillRect(cx - 6, cy + 9, 12, 2);
    }
    g.lineWidth = 1;
  }

  // ---------------------------------------------------------------------------------------------
  // Damage to the player: bar, flash, direction of fire
  // ---------------------------------------------------------------------------------------------
  private trackHealth(b: Battle): void {
    const s = b.playerSoldier;
    const dt = this.lastDrawTime < 0 ? 0 : Math.max(0, b.time - this.lastDrawTime);
    this.lastDrawTime = b.time;
    if (!s) {
      this.hurtSoldier = null;
      return;
    }
    const h = s.alive ? s.injury.health : 0;
    if (s !== this.hurtSoldier) {
      this.hurtSoldier = s;
      this.shownHealth = this.lagHealth = h;
      this.marks.length = 0;
      this.lastMarkTime = b.time;
      this.flash = 0;
      return;
    }
    if (h < this.shownHealth - 0.75) {
      // A hit (bleeding takes well under a point per frame).
      this.flash = Math.min(1, 0.45 + (this.shownHealth - h) / 40);
      this.flashTime = b.time;
    }
    this.shownHealth = h;
    if (h > this.lagHealth) this.lagHealth = h;
    else if (b.time - this.flashTime > 0.5) this.lagHealth = Math.max(h, this.lagHealth - dt * 60);
    for (const e of s.hitLog) {
      if (e.time <= this.lastMarkTime) continue;
      this.marks.push({ time: e.time, dir: e.dir.clone(), dmg: e.dmg });
      this.lastMarkTime = e.time;
    }
    while (this.marks.length && (b.time - this.marks[0].time > 2.2 || this.marks.length > 6)) this.marks.shift();
  }

  /** Red edge flash on every hit and the direction marks round the crosshair. */
  private damageFlash(b: Battle): void {
    const s = b.playerSoldier;
    if (!s) return;
    const g = this.g;
    const W = this.w, H = this.h;
    const age = b.time - this.flashTime;
    if (age < 0.9 && this.flash > 0) {
      const a = this.flash * Math.exp(-age * 4);
      const grad = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.55);
      grad.addColorStop(0, 'rgba(150,10,5,0)');
      grad.addColorStop(1, `rgba(150,10,5,${0.75 * a})`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }
    if (!s.alive || s.inVehicle) return;
    const fwd = s.forwardFlat();
    for (const m of this.marks) {
      const t = b.time - m.time;
      const a = Math.max(0, 1 - t / 2.2) * Math.min(1, 0.55 + m.dmg / 40);
      if (a <= 0) continue;
      const d = m.dir;
      // 0 = straight ahead, positive = to the right (canvas rotation is clockwise).
      const ang = Math.atan2(-(d.x * fwd.z - d.z * fwd.x), d.x * fwd.x + d.z * fwd.z);
      const r = Math.min(W, H) * 0.17;
      const span = 0.32;
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(ang);
      g.lineWidth = 9;
      g.strokeStyle = `rgba(0,0,0,${0.35 * a})`;
      g.beginPath();
      g.arc(0, 0, r, -Math.PI / 2 - span, -Math.PI / 2 + span);
      g.stroke();
      g.lineWidth = 6;
      g.strokeStyle = `rgba(205,38,28,${0.95 * a})`;
      g.beginPath();
      g.arc(0, 0, r, -Math.PI / 2 - span, -Math.PI / 2 + span);
      g.stroke();
      g.fillStyle = `rgba(205,38,28,${0.95 * a})`;
      g.beginPath();
      g.moveTo(-10, -r - 6);
      g.lineTo(10, -r - 6);
      g.lineTo(0, -r - 20);
      g.closePath();
      g.fill();
      g.restore();
    }
    g.lineWidth = 1;
  }

  /** Health bar, bottom left: drops at once, the lost part drains away in red, flashes on a hit. */
  private healthBlock(b: Battle, s: Soldier): void {
    const g = this.g;
    const H = this.h;
    const inj = s.injury;
    const max = inj.maxHealth;
    const h = s.alive ? Math.max(0, inj.health) : 0;
    const x = 24, y = H - 82, w = 240, bh = 14;
    this.text(`${s.name.toUpperCase()}  —  ${s.cls !== undefined ? ['RIFLEMAN', 'MEDIC', 'MACHINE GUNNER', 'SNIPER', 'ENGINEER', 'ANTI-TANK', 'SQUAD LEADER'][s.cls] : ''}`, x, y - 13, 13, DIM);
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(x, y, w, bh);
    const lag = Math.max(h, Math.min(max, this.lagHealth));
    if (lag > h) {
      g.fillStyle = 'rgba(232,70,52,0.95)';
      g.fillRect(x + (w * h) / max, y, (w * (lag - h)) / max, bh);
    }
    const bleeding = inj.bleedPerSecond > 0 && s.alive;
    g.globalAlpha = bleeding ? 0.75 + 0.25 * Math.sin(b.time * 7) : 1;
    g.fillStyle = h < 35 ? RED : h < 60 ? '#cfa052' : '#b9b08f';
    g.fillRect(x, y, (w * h) / max, bh);
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    for (let i = 1; i < 4; i++) {
      const tx = Math.round(x + (w * i) / 4) + 0.5;
      g.beginPath();
      g.moveTo(tx, y + 2);
      g.lineTo(tx, y + bh - 2);
      g.stroke();
    }
    const hitA = Math.max(0, 1 - (b.time - this.flashTime) / 0.6);
    g.strokeStyle = hitA > 0 ? `rgba(255,${Math.round(220 - 170 * hitA)},${Math.round(200 - 160 * hitA)},${0.55 + 0.45 * hitA})` : DIM;
    g.lineWidth = hitA > 0 ? 2 : 1;
    g.strokeRect(x + 0.5, y + 0.5, w - 1, bh - 1);
    g.lineWidth = 1;
    this.text(`${Math.ceil(h)}`, x + w + 10, y + bh / 2 + 1, 16, h < 35 ? RED : INK, 'left', true);
    const status: string[] = [];
    if (bleeding) status.push(`BLEEDING  [${keyName('bandage')}] bandage (${s.bandages})`);
    if (inj.legWound) status.push('LEG WOUND');
    if (inj.armWound) status.push('ARM WOUND');
    if (s.stance === 'crouch') status.push('CROUCHED');
    if (s.stance === 'prone') status.push('PRONE');
    if (s.busy > 0) status.push(`${s.busyLabel.toUpperCase()}...`);
    this.text(status.join('   '), x, y + bh + 14, 12, bleeding ? RED : DIM, 'left', true);
  }

  /** "PRESS F – OPEN WEAPON CRATE" box with a key cap. */
  private prompt(keyLabel: string, label: string, enabled: boolean, reason: string | undefined, y: number): void {
    const g = this.g;
    g.font = `bold 15px ${FONT}`;
    const text = enabled ? `PRESS ${keyLabel} – ${label}` : `${label} – ${(reason ?? 'unavailable').toUpperCase()}`;
    const tw = g.measureText(text).width;
    const capW = Math.max(26, keyLabel.length * 10 + 12);
    const w = tw + capW + 34, x = this.w / 2 - w / 2;
    g.fillStyle = 'rgba(16,16,12,0.62)';
    g.fillRect(x, y - 16, w, 32);
    g.strokeStyle = enabled ? 'rgba(236,228,204,0.5)' : 'rgba(236,228,204,0.2)';
    g.strokeRect(x + 0.5, y - 15.5, w - 1, 31);
    g.fillStyle = enabled ? 'rgba(236,228,204,0.92)' : 'rgba(236,228,204,0.3)';
    g.fillRect(x + 8, y - 11, capW, 22);
    g.fillStyle = '#16160f';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(keyLabel, x + 8 + capW / 2, y + 1);
    this.text(text, x + capW + 20, y + 1, 15, enabled ? INK : DIM, 'left', true);
  }

  /** Inventory bar, bottom right: six slots, the one in hand highlighted. */
  private inventory(b: Battle, pc: PlayerController, s: Soldier): void {
    const g = this.g;
    const W = this.w, H = this.h;
    const sw = 76, sh = 54, gap = 4;
    const x0 = W - 20 - (sw * 6 + gap * 5), y0 = H - 20 - sh;
    const short = (n: string, max = 12): string => (n.length > max ? `${n.slice(0, max - 1)}.` : n);
    // the BAR's rate (S / F) or a launcher's sight setting, after the round count
    const modeTag = (w: WeaponState): string => {
      const r = w.spec.rates;
      if (r && r.length > 1) return w.rpm === Math.min(...r) ? ' S' : ' F';
      if (w.spec.sightRanges && w.spec.sightRanges.length > 1) return ` ${rangeLabel(w.spec, w.sightRange)}`;
      return '';
    };
    const slots: { label: string; count: string; icon: (x: number, y: number) => void; has: boolean }[] = [
      { label: s.weapons[0].spec.short ?? short(s.weapons[0].spec.name), count: `${s.weapons[0].ammo}/${s.weapons[0].reserve}${modeTag(s.weapons[0])}`, icon: (x, y) => this.iconGun(x, y, s.weapons[0].spec.category), has: true },
      { label: s.weapons[1] ? s.weapons[1].spec.short ?? short(s.weapons[1].spec.name) : '—', count: s.weapons[1] ? `${s.weapons[1].ammo}/${s.weapons[1].reserve}` : '', icon: (x, y) => this.iconGun(x, y, s.weapons[1]?.spec.category ?? 'pistol'), has: s.weapons.length > 1 },
      { label: GRENADE_LABEL[s.grenadeId] ?? 'wz. 33', count: `×${s.grenades}`, icon: (x, y) => this.iconGrenade(x, y, s.grenadeId === 'stg24' || s.grenadeId === 'geballte_ladung' || s.grenadeId === 'rgd33'), has: s.grenades > 0 },
      { label: 'Bandage', count: `×${s.bandages}`, icon: (x, y) => this.iconBandage(x, y), has: s.bandages > 0 },
      s.repairKits > 0
        ? { label: 'Repair kit', count: `×${s.repairKits}`, icon: (x, y) => this.iconKit(x, y, false), has: true }
        : { label: 'Medical kit', count: `×${s.medKits}`, icon: (x, y) => this.iconKit(x, y, true), has: s.medKits > 0 },
      { label: 'Binoculars', count: '', icon: (x, y) => this.iconBinoculars(x, y), has: s.binoculars },
    ];
    slots.forEach((sl, i) => {
      const x = x0 + i * (sw + gap);
      const sel = s.slot === i + 1;
      g.fillStyle = sel ? 'rgba(60,56,40,0.78)' : 'rgba(16,16,12,0.55)';
      g.fillRect(x, y0, sw, sh);
      g.strokeStyle = sel ? 'rgba(240,211,138,0.95)' : 'rgba(236,228,204,0.25)';
      g.lineWidth = sel ? 2 : 1;
      g.strokeRect(x + 0.5, y0 + 0.5, sw - 1, sh - 1);
      g.lineWidth = 1;
      g.globalAlpha = sl.has ? 1 : 0.28;
      this.text(`${i + 1}`, x + 5, y0 + 9, 11, sel ? '#f0d38a' : DIM, 'left', true);
      sl.icon(x + sw / 2, y0 + 22);
      this.text(sl.label, x + sw / 2, y0 + 40, 10, INK, 'center');
      if (sl.count) this.text(sl.count, x + sw - 4, y0 + 9, 10, INK, 'right', true);
      g.globalAlpha = 1;
    });
    // Item in hand, above the bar
    const w = s.weapon;
    const yT = y0 - 14;
    if (s.weaponInHand) {
      this.text(w.spec.name, W - 20, yT - 34, 14, INK, 'right', true);
      this.text(`${w.ammo} / ${w.reserve}`, W - 20, yT - 12, 22, w.ammo === 0 ? RED : INK, 'right', true);
      if (w.reloading) this.bar(W - 180, yT + 2, 160, 6, w.reloadProgress, '#b9b08f');
      else this.text(`${w.munition.name}  ·  ${w.spec.mode === 'bolt' ? 'BOLT ACTION' : w.spec.mode === 'auto' ? 'AUTOMATIC' : w.spec.mode === 'semi' ? 'SEMI-AUTO' : 'SINGLE SHOT'}`, W - 20, yT + 4, 11, DIM, 'right');
    } else {
      const use = s.slot === 3 ? 'LMB throw · RMB+LMB short lob' : s.slot === 4 ? 'LMB bandage' : s.slot === 5 ? (s.repairKits > 0 ? 'LMB repair vehicle in front' : 'LMB treat comrade / yourself') : 'RMB look · LMB spot enemy';
      this.text(slots[s.slot - 1].label, W - 20, yT - 22, 14, INK, 'right', true);
      this.text(use, W - 20, yT, 11, DIM, 'right');
    }
    if (pc.notice && b.time - pc.noticeTime < 2) this.text(pc.notice.toUpperCase(), W - 20, yT - 56, 13, '#f0d38a', 'right', true);
  }

  /** Wheeled vehicle: speed, fuel, engine, tyres, seat and the controls. */
  private vehicleHud(b: Battle, pc: PlayerController): void {
    const v = b.playerVehicle!;
    const s = b.playerSoldier;
    const H = this.h;
    const d = v.damage;
    const x = 24, y0 = H - 168;
    const g = this.g;
    g.fillStyle = 'rgba(16,16,12,0.55)';
    g.fillRect(x - 10, y0 - 18, 300, 166);
    this.text(v.spec.name.toUpperCase(), x, y0, 14, INK, 'left', true);
    this.text(`Seat: ${v.spec.seats[b.playerSeat]?.name ?? '-'}${v.seats.length > 1 ? `   (${keyName('slot1')}–${v.seats.length} change seat)` : ''}`, x, y0 + 18, 11, DIM);
    const kmh = Math.abs(v.drive.speed * 3.6);
    this.text(`${kmh.toFixed(0)}`, x, y0 + 48, 30, INK, 'left', true);
    this.text(`km/h${v.drive.speed < -0.3 ? '  REVERSE' : ''}`, x + 62, y0 + 54, 12, DIM);
    if (v.spec.kind === 'bicycle') {
      this.text('PEDALLING', x, y0 + 80, 11, DIM, 'left', true);
    } else {
      this.text('FUEL', x, y0 + 80, 11, DIM);
      this.bar(x + 44, y0 + 75, 150, 9, v.fuelFraction, v.fuelFraction < 0.15 ? RED : '#b9b08f');
      this.text(`${v.drive.fuel.toFixed(0)} l${d.fuelLeak > 0 ? '  LEAKING' : ''}`, x + 202, y0 + 80, 11, d.fuelLeak > 0 ? RED : DIM);
      const eng = d.engine <= 0 ? 'WRECKED' : !v.drive.engineOn ? 'OFF' : d.engine < 0.5 ? 'DAMAGED' : 'RUNNING';
      this.text(`ENGINE ${eng}`, x, y0 + 98, 11, d.engine < 0.5 ? RED : DIM, 'left', true);
    }
    // Tyres
    const tyres = v.spec.kind === 'motorcycle' || v.spec.kind === 'bicycle' ? [0, 2] : [0, 1, 2, 3];
    // Tyre diagram, front at the top: red = flat.
    for (const i of tyres) {
      g.fillStyle = d.tyres[i] > 0 ? 'rgba(185,176,143,0.9)' : RED;
      g.fillRect(x + 150 + (v.spec.kind === 'motorcycle' || v.spec.kind === 'bicycle' ? 7 : (i % 2) * 14), y0 + 90 + Math.floor(i / 2) * 14, 8, 11);
    }
    this.text('TYRES', x + 186, y0 + 98, 11, DIM);
    this.bar(x, y0 + 112, 194, 6, Math.max(0, d.body), d.body < 0.35 ? RED : '#8c8770');
    this.text('BODY', x + 202, y0 + 115, 11, DIM);
    if (d.onFire) this.text('FIRE! GET OUT', this.w / 2, this.h * 0.3, 22, RED, 'center', true);
    if (s && s.alive && s.injury.health < s.injury.maxHealth) {
      this.bar(x, y0 + 130, 194, 6, s.injury.health / s.injury.maxHealth, s.injury.health < 35 ? RED : '#b9b08f');
      this.text('YOU', x + 202, y0 + 133, 11, s.injury.bleedPerSecond > 0 ? RED : DIM);
    }
    const driver = b.playerSeat === v.driverSeat;
    const help = driver
      ? `${keyName('forward')}/${keyName('back')} throttle · ${keyName('left')}/${keyName('right')} steer · ${keyName('jump')} brake · ${keyName('engine')} engine · ${keyName('camera')} camera · ${keyName('interact')} get out`
      : `Mouse look · ${keyName('camera')} camera · ${keyName('interact')} get out`;
    this.text(help, this.w / 2, this.h - 18, 11, DIM, 'center');
    void pc;
  }

  private iconGun(cx: number, cy: number, cat: string): void {
    const g = this.g;
    g.fillStyle = 'rgba(236,228,204,0.85)';
    if (cat === 'pistol') {
      g.fillRect(cx - 10, cy - 5, 18, 5);
      g.fillRect(cx + 2, cy - 1, 6, 9);
      return;
    }
    if (cat === 'launcher') {
      // a tube with a grip under it (and the warhead of a Panzerfaust would sit at the right end)
      g.fillRect(cx - 22, cy - 3, 44, 5);
      g.fillRect(cx - 2, cy + 2, 4, 6);
      return;
    }
    const long = cat === 'rifle' || cat === 'sniper' || cat === 'atRifle';
    const L = long ? 46 : cat === 'smg' ? 30 : 40;
    g.fillRect(cx - L / 2, cy - 2, L, 3);
    g.fillRect(cx - L / 2 - 2, cy - 1, 13, 6);
    if (cat === 'smg' || cat === 'lmg') g.fillRect(cx - 3, cy + 1, 4, 8);
    if (cat === 'sniper') g.fillRect(cx - 8, cy - 6, 14, 3);
    if (cat === 'atRifle') g.fillRect(cx + L / 2 - 4, cy - 3, 6, 5);
  }

  private iconGrenade(cx: number, cy: number, stick: boolean): void {
    const g = this.g;
    g.fillStyle = 'rgba(236,228,204,0.85)';
    if (stick) {
      g.fillRect(cx - 14, cy - 1, 20, 3);
      g.fillRect(cx + 6, cy - 4, 9, 9);
    } else {
      g.beginPath();
      g.ellipse(cx, cy + 1, 6, 8, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(cx - 2, cy - 10, 5, 4);
    }
  }

  private iconBandage(cx: number, cy: number): void {
    const g = this.g;
    g.strokeStyle = 'rgba(236,228,204,0.85)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(cx - 3, cy, 6, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(cx + 3, cy + 6);
    g.lineTo(cx + 14, cy + 6);
    g.stroke();
    g.lineWidth = 1;
  }

  private iconKit(cx: number, cy: number, medical: boolean): void {
    const g = this.g;
    g.fillStyle = 'rgba(236,228,204,0.85)';
    g.fillRect(cx - 11, cy - 7, 22, 15);
    g.fillStyle = medical ? '#b3262b' : '#3a3a33';
    if (medical) {
      g.fillRect(cx - 2, cy - 5, 4, 11);
      g.fillRect(cx - 5, cy - 2, 10, 4);
    } else {
      g.fillRect(cx - 7, cy - 1, 14, 3);
      g.fillRect(cx + 4, cy - 4, 3, 9);
    }
  }

  private iconBinoculars(cx: number, cy: number): void {
    const g = this.g;
    g.fillStyle = 'rgba(236,228,204,0.85)';
    g.fillRect(cx - 11, cy - 6, 8, 13);
    g.fillRect(cx + 3, cy - 6, 8, 13);
    g.fillRect(cx - 3, cy - 3, 6, 4);
  }

  private objectives(b: Battle, cam: PerspectiveCamera): void {
    const m = b.mission;
    const W = this.w;
    const g = this.g;
    // Ticket and timer strip
    const t = Math.ceil(m.timeLeft);
    this.text(`${Math.floor(t / 60)}:${(t % 60).toString().padStart(2, '0')}`, W / 2, 66, 15, INK, 'center', true);
    this.text(`${sideLabel(Faction.Poland)} ${m.tickets[Faction.Poland]}`, W / 2 - 70, 66, 13, PL_COL, 'right', true);
    this.text(`${m.tickets[Faction.Germany]} ${sideLabel(Faction.Germany)}`, W / 2 + 70, 66, 13, DE_COL, 'left', true);
    // an assault from the ships: the men still aboard the transports, waiting for the boats
    if (b.landing?.fromShips) {
      const right = b.landing.faction === Faction.Germany;
      this.text(`Afloat: ${b.landing.afloat()}`, W / 2 + (right ? 70 : -70), 46, 12, right ? DE_COL : PL_COL, right ? 'left' : 'right', true);
    }
    let x = W / 2 - (m.captures.length * 70) / 2 + 35;
    for (const o of m.captures) {
      const z = o.zone!;
      const owner = z.owner;
      const col = owner === Faction.Poland ? PL_COL : owner === Faction.Germany ? DE_COL : DIM;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(x - 30, 80, 60, 22);
      g.fillStyle = z.control < 0 ? 'rgba(217,212,199,0.6)' : 'rgba(154,165,154,0.6)';
      g.fillRect(x - 30, 98, 60 * Math.abs(z.control), 4);
      g.strokeStyle = z.locked && !o.done ? 'rgba(255,255,255,0.15)' : z.contested ? RED : col;
      g.strokeRect(x - 29.5, 80.5, 59, 21);
      this.text(z.def.name.split(' ').map((w) => w[0]).join('').slice(0, 3).toUpperCase(), x, 91, 12, col, 'center', true);
      x += 70;
    }
    // Text objectives (air/tank)
    let y = 120;
    for (const o of m.objectives) {
      if (o.kind === 'capture') continue;
      const mine = o.side === b.playerFaction;
      const label = `${mine ? '▶' : '◇'} ${o.label}  ${o.progress}/${o.required ?? 1}${o.done ? '  ✓' : ''}`;
      this.text(label, 16, y, 13, mine ? INK : DIM);
      y += 18;
    }
    // World markers for zones. While aiming down the sights, a label near the screen centre would sit on
    // the front post: it fades out within ~60 px of the centre.
    const ps = b.playerSoldier;
    const aiming = !!ps && ps.alive && !ps.inVehicle && ps.aiming;
    const H = this.h;
    for (const o of m.captures) {
      const z = o.zone!;
      if (z.locked && !o.done && o !== m.activeCapture) continue;
      const p = new Vector3(z.def.x, b.world.col.heightAt(z.def.x, z.def.z) + 6, z.def.z);
      const s = this.project(p, cam);
      if (s.behind) continue;
      const pp = b.playerPosition();
      const dist = pp ? Math.round(pp.distanceTo(p)) : 0;
      const attack = b.playerFaction === b.scenario.attacker;
      const verb = o === m.activeCapture ? (attack ? 'ATTACK' : 'DEFEND') : '';
      let alpha = 1;
      if (aiming) {
        // distance from the centre to the label block (name line to distance line)
        const dx = Math.max(0, Math.abs(s.x - W / 2) - 70);
        const dy = Math.max(0, Math.abs(s.y + 7 - H / 2) - 10);
        alpha = Math.min(1, Math.max(0.0, (Math.hypot(dx, dy) - 30) / 30));
        if (alpha <= 0.01) continue;
      }
      g.globalAlpha = alpha;
      const name = `◆ ${z.def.name}`;
      const sub = `${verb} ${dist} m`;
      const bw = Math.max(this.measure(name, 13, true), this.measure(sub, 11)) + 6;
      // Behind a friend's nameplate (or another zone's label) the block moves just above or below it,
      // with a thin line and a small diamond back to the zone's point.
      const dy = this.placeLabel(s.x - bw / 2, s.y - 9, bw, 31);
      const col = z.contested ? RED : INK;
      if (dy !== 0) {
        this.leader(s.x, s.y, s.x, dy > 0 ? s.y + dy - 9 : s.y + dy + 22, DIM);
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(s.x, s.y - 4);
        g.lineTo(s.x + 4, s.y);
        g.lineTo(s.x, s.y + 4);
        g.lineTo(s.x - 4, s.y);
        g.fill();
      }
      this.text(name, s.x, s.y + dy, 13, col, 'center', true);
      this.text(sub, s.x, s.y + dy + 15, 11, DIM, 'center');
      g.globalAlpha = 1;
    }
    // Friendly markers (realism option)
    if (settings.realismOptions.friendlyMarkers) {
      for (const c of b.combatants()) {
        if (!c.alive || c.faction !== b.playerFaction || b.isPlayer(c) || c.kind === 'horse') continue;
        const pp = b.playerPosition();
        if (!pp || c.center.distanceTo(pp) > (c.kind === 'aircraft' ? 4000 : 250)) continue;
        const s = this.project(c.center.clone().setY(c.center.y + (c.kind === 'soldier' ? 1.3 : 3)), cam);
        if (s.behind) continue;
        g.fillStyle = 'rgba(120,190,255,0.85)';
        g.beginPath();
        g.moveTo(s.x - 4, s.y - 5);
        g.lineTo(s.x + 4, s.y - 5);
        g.lineTo(s.x, s.y);
        g.fill();
      }
    }
  }

  /** Online: the callsign of every real player on our side, over his head at any range (name and
   *  distance), or pinned to the screen edge with an arrow when he is off-screen or behind us. Never
   *  for the enemy and never for AI soldiers. */
  private friendNames(b: Battle, cam: PerspectiveCamera): void {
    const net = b.net;
    if (!net) return;
    const friends = net.friends(b.playerFaction);
    if (!friends.length) return;
    const g = this.g;
    const W = this.w, H = this.h;
    const from = b.playerPosition() ?? cam.position;
    const ps = b.playerSoldier;
    const aiming = !!ps && ps.alive && !ps.inVehicle && ps.aiming;
    const head = new Vector3();
    const local = new Vector3();
    const M = 34; // edge inset for pinned markers
    const top = 64, bottom = H - 40; // keep clear of the compass and the bottom edge
    cam.updateMatrixWorld();
    for (const f of friends) {
      // riding with us (same lorry, sidecar, tank): no name over our own seat
      if (f.ride && (f.ride === b.playerVehicle || f.ride === b.playerTank)) continue;
      head.copy(f.pos).setY(f.pos.y + f.top);
      const dist = Math.round(head.distanceTo(from));
      const label = `${f.name} · ${dist >= 10000 ? `${(dist / 1000).toFixed(1)} km` : `${dist} m`}`;
      const s = this.project(head, cam);
      const onScreen = !s.behind && s.x >= M && s.x <= W - M && s.y >= top && s.y <= bottom;
      if (onScreen) {
        // very close: the name would cover him; fade it out under 4 m, fully shown from 12 m
        let alpha = clamp((dist - 4) / 8, 0, 1);
        if (aiming) {
          const dx = Math.max(0, Math.abs(s.x - W / 2) - 60);
          const dy = Math.max(0, Math.abs(s.y - H / 2) - 12);
          alpha *= clamp((Math.hypot(dx, dy) - 30) / 30, 0, 1);
        }
        if (alpha <= 0.02) continue;
        const size = Math.round(clamp(16 - Math.log2(1 + dist / 50) * 1.6, 11, 16));
        g.globalAlpha = alpha;
        g.fillStyle = FRIEND;
        g.beginPath();
        g.moveTo(s.x - 4, s.y - 4);
        g.lineTo(s.x + 4, s.y - 4);
        g.lineTo(s.x, s.y + 1);
        g.fill();
        // The box covers the name and the pointer; two friends side by side stack their names upward.
        const lw = this.measure(label, size, true) + 6;
        const ly = s.y - 6 - size * 0.6;
        const dy = this.placeLabel(s.x - lw / 2, ly - size / 2 - 2, lw, s.y + 2 - (ly - size / 2 - 2), [-1]);
        if (dy !== 0) this.leader(s.x, s.y - 4, s.x, ly + dy + size / 2, FRIEND);
        this.text(label, s.x, ly + dy, size, FRIEND, 'center', true);
        g.globalAlpha = 1;
        continue;
      }
      // Off-screen or behind: direction in the camera's frame (x right, y up), pinned to the edge.
      local.copy(head).applyMatrix4(cam.matrixWorldInverse);
      let dx = local.x, dy = -local.y;
      if (Math.hypot(dx, dy) < 1e-3) dy = 1; // straight behind: point down
      const cx = W / 2, cy = (top + bottom) / 2;
      const hw = W / 2 - M, hh = (bottom - top) / 2;
      const k = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hh / Math.max(1e-6, Math.abs(dy)));
      const x = cx + dx * k, y = cy + dy * k;
      const ang = Math.atan2(dy, dx);
      g.save();
      g.globalAlpha = 0.9;
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = FRIEND;
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(10, 0);
      g.lineTo(-4, -7);
      g.lineTo(-1, 0);
      g.lineTo(-4, 7);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
      // the name sits inside the screen, next to the arrow
      const tx = clamp(x - Math.cos(ang) * 16, 8, W - 8);
      const ty = clamp(y - Math.sin(ang) * 16, top, bottom);
      const align: CanvasTextAlign = x > W - M - 1 ? 'right' : x < M + 1 ? 'left' : 'center';
      g.globalAlpha = 0.9;
      const ey = ty + (y > bottom - 1 ? -6 : y < top + 1 ? 6 : 0);
      const ew = this.measure(label, 11, true) + 4;
      const ex = align === 'right' ? tx - ew : align === 'left' ? tx : tx - ew / 2;
      // pinned names along the same edge stack away from it instead of printing over each other
      const edy = this.placeLabel(ex, ey - 8, ew, 16, [ey > (top + bottom) / 2 ? -1 : 1]);
      this.text(label, tx, ey + edy, 11, FRIEND, align, true);
      g.globalAlpha = 1;
    }
  }

  private radioLog(b: Battle): void {
    let y = this.h * 0.42;
    for (const m of b.radio.slice(-4)) {
      const age = b.time - m.time;
      if (age > 14) continue;
      const a = age > 11 ? (14 - age) / 3 : 1;
      this.text(`${m.from.toUpperCase()}:`, 16, y, 12, `rgba(240,211,138,${a})`, 'left', true);
      this.text(m.text, 16, y + 15, 12, `rgba(236,228,204,${0.9 * a})`);
      y += 36;
    }
  }

  /** Marker shapes by target category. */
  marker(x: number, y: number, kind: 'fighter' | 'bomber' | 'ground' | 'aa' | 'waypoint', color: string, label: string): void {
    const g = this.g;
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = 1.5;
    g.beginPath();
    if (kind === 'fighter') {
      g.moveTo(x, y - 7); g.lineTo(x + 7, y + 6); g.lineTo(x - 7, y + 6); g.closePath(); g.stroke();
    } else if (kind === 'bomber') {
      g.moveTo(x - 11, y); g.lineTo(x, y - 6); g.lineTo(x + 11, y); g.lineTo(x, y + 6); g.closePath(); g.stroke();
    } else if (kind === 'aa') {
      g.moveTo(x - 6, y + 6); g.lineTo(x, y - 7); g.lineTo(x + 6, y + 6); g.moveTo(x - 7, y); g.lineTo(x + 7, y); g.stroke();
    } else if (kind === 'ground') {
      g.rect(x - 6, y - 5, 12, 10); g.stroke();
    } else {
      g.moveTo(x, y - 9); g.lineTo(x + 7, y); g.lineTo(x, y + 9); g.lineTo(x - 7, y); g.closePath(); g.stroke();
      g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
    }
    g.lineWidth = 1;
    if (label) this.text(label, x, y + 16, 10, color, 'center');
  }

  /** Off-screen targets get an arrow on the screen edge. */
  private edgeArrow(p: Vector3, cam: PerspectiveCamera, color: string, label: string): void {
    const v = p.clone().project(cam);
    let x = v.x, y = v.y;
    if (v.z > 1) {
      x = -x;
      y = -y;
    }
    if (Math.abs(x) <= 0.95 && Math.abs(y) <= 0.9 && v.z <= 1) return;
    const k = 0.9 / Math.max(Math.abs(x), Math.abs(y), 1e-3);
    x *= k;
    y *= k;
    const sx = (x * 0.5 + 0.5) * this.w, sy = (-y * 0.5 + 0.5) * this.h;
    const ang = Math.atan2(-y, x);
    const g = this.g;
    g.save();
    g.translate(sx, sy);
    g.rotate(ang);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(12, 0); g.lineTo(-6, -7); g.lineTo(-6, 7); g.closePath(); g.fill();
    g.restore();
    this.text(label, sx, sy + 18, 10, color, 'center');
  }

  private killFeed(b: Battle): void {
    let y = 30;
    for (const k of b.kills.slice(-6)) {
      const age = b.time - k.time;
      if (age > 9) continue;
      this.text(k.text, this.w - 16, y, 12, k.player ? '#f0d38a' : DIM, 'right');
      y += 17;
    }
  }

  private infantry(b: Battle, pc: PlayerController): void {
    const s = b.playerSoldier!;
    const g = this.g;
    const W = this.w, H = this.h;
    if (!s.alive) {
      this.healthBlock(b, s);
      return;
    }
    // Serving a heavy machine gun: its own panel and sight picture
    if (b.playerGun) {
      drawEmplacedHud(g, b.playerGun, W, H, pc.gunSight, b.time);
      this.healthBlock(b, s);
      return;
    }
    // Binoculars: two overlapping circles and a mil scale
    if (pc.binocularView) {
      g.fillStyle = '#000';
      g.beginPath();
      g.rect(0, 0, W, H);
      const r = H * 0.36;
      g.arc(W / 2 - r * 0.62, H / 2, r, 0, Math.PI * 2, true);
      g.fill();
      g.beginPath();
      g.rect(0, 0, W, H);
      g.arc(W / 2 + r * 0.62, H / 2, r, 0, Math.PI * 2, true);
      g.fill();
      g.strokeStyle = 'rgba(20,20,20,0.85)';
      g.beginPath();
      g.moveTo(W / 2 - r * 0.8, H / 2);
      g.lineTo(W / 2 + r * 0.8, H / 2);
      for (let i = -8; i <= 8; i++) {
        const x = W / 2 + i * r * 0.09;
        g.moveTo(x, H / 2 - (i % 5 === 0 ? 9 : 4));
        g.lineTo(x, H / 2);
      }
      g.stroke();
    }
    // Crosshair (hip fire only; realism hides it in simulator)
    if (!s.aiming && s.weaponInHand && settings.realismOptions.crosshair) {
      const spread = Math.max(6, (s.spreadDeg() * DEG / ((pc.camera.fov * DEG) / 2)) * (H / 2));
      g.strokeStyle = 'rgba(236,228,204,0.8)';
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(W / 2 + dx * spread, H / 2 + dy * spread);
        g.lineTo(W / 2 + dx * (spread + 7), H / 2 + dy * (spread + 7));
      }
      g.stroke();
      g.fillStyle = 'rgba(236,228,204,0.8)';
      g.fillRect(W / 2 - 1, H / 2 - 1, 2, 2);
    }
    const inj = s.injury;
    // Suppression and damage vignette
    const sup = inj.suppression;
    if (sup > 0.05 || inj.health < 40) {
      const grad = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, inj.health < 40 ? `rgba(90,0,0,${0.5 - inj.health / 100})` : `rgba(0,0,0,${sup * 0.6})`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }
    // Scope overlay
    if (pc.viewmodel.scoped) {
      g.fillStyle = '#000';
      g.beginPath();
      g.rect(0, 0, W, H);
      g.arc(W / 2, H / 2, H * 0.42, 0, Math.PI * 2, true);
      g.fill();
      g.strokeStyle = '#000';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(W / 2 - H * 0.42, H / 2);
      g.lineTo(W / 2 - 8, H / 2);
      g.moveTo(W / 2 + 8, H / 2);
      g.lineTo(W / 2 + H * 0.42, H / 2);
      g.moveTo(W / 2, H / 2 + 6);
      g.lineTo(W / 2, H / 2 + H * 0.42);
      if (s.weapon.spec.reticle === 'cross') {
        // US M73B1: a plain crosshair, the upper wire too
        g.moveTo(W / 2, H / 2 - 6);
        g.lineTo(W / 2, H / 2 - H * 0.42);
      }
      g.stroke();
      g.lineWidth = 1;
    }
    // weapons and ammo over the scope mask (it used to hide the round count while looking through a scope)
    this.inventory(b, pc, s);
    this.healthBlock(b, s);
  }

  /** Colour of a condition bar: green, amber, red as it runs down. */
  private conditionColour(h: number): string {
    return h > 0.6 ? '#8fb98f' : h > 0.3 ? '#e0b060' : RED;
  }

  /** The player's tank: overall condition bar with a row of module icons (engine, tracks, gun, crew, optics). */
  private tankCondition(t: Tank, x: number, y: number): void {
    const d = t.damage;
    const h = t.alive ? tankHealth(t.spec, d) : 0;
    const status = t.alive ? tankStatus(d) : tankStatus(d) ?? 'DESTROYED';
    this.text('CONDITION', x, y, 11, DIM);
    this.text(status ?? `${Math.round(h * 100)}%`, x + 200, y, 11, status ? RED : INK, 'right', true);
    this.bar(x, y + 8, 200, 8, h, this.conditionColour(h));
    const ms = moduleStates(t.spec, d);
    const col = (st: ModuleState): string => (st === 'ok' ? 'rgba(143,185,143,0.9)' : st === 'damaged' ? '#e0b060' : RED);
    const icons: [ModuleState, (cx: number, cy: number) => void][] = [
      [ms.engine, (cx, cy) => this.iconEngine(cx, cy)],
      [ms.tracks, (cx, cy) => this.iconTracks(cx, cy)],
      [ms.gun, (cx, cy) => this.iconTankGun(cx, cy)],
      [ms.crew, (cx, cy) => this.iconCrew(cx, cy)],
      [ms.optics, (cx, cy) => this.iconOptics(cx, cy)],
    ];
    const g = this.g;
    icons.forEach(([st, draw], i) => {
      const cx = x + 12 + i * 30, cy = y + 32;
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(cx - 12, cy - 10, 24, 20);
      g.strokeStyle = col(st);
      g.fillStyle = col(st);
      g.lineWidth = 1.5;
      draw(cx, cy);
      if (st === 'out') {
        g.strokeStyle = RED;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(cx - 10, cy + 8);
        g.lineTo(cx + 10, cy - 8);
        g.stroke();
      }
      g.lineWidth = 1;
    });
  }

  private iconEngine(cx: number, cy: number): void {
    const g = this.g;
    g.strokeRect(cx - 7, cy - 4, 12, 9);
    g.fillRect(cx - 5, cy - 7, 4, 3);
    g.fillRect(cx + 5, cy - 1, 3, 3);
    g.beginPath();
    g.moveTo(cx - 9, cy);
    g.lineTo(cx - 7, cy);
    g.stroke();
  }

  private iconTracks(cx: number, cy: number): void {
    const g = this.g;
    g.beginPath();
    g.roundRect(cx - 9, cy - 4, 18, 9, 4);
    g.stroke();
    for (const dx of [-5, 0, 5]) {
      g.beginPath();
      g.arc(cx + dx, cy + 0.5, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }

  private iconTankGun(cx: number, cy: number): void {
    const g = this.g;
    g.beginPath();
    g.arc(cx - 3, cy + 3, 5, Math.PI, 0);
    g.closePath();
    g.stroke();
    g.fillRect(cx + 1, cy - 2, 9, 2);
    g.fillRect(cx - 9, cy + 3, 13, 2);
  }

  private iconCrew(cx: number, cy: number): void {
    const g = this.g;
    g.beginPath();
    g.arc(cx, cy - 3, 3, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(cx, cy + 7, 6, Math.PI, 0);
    g.fill();
  }

  private iconOptics(cx: number, cy: number): void {
    const g = this.g;
    g.beginPath();
    g.ellipse(cx, cy, 8, 4.5, 0, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 2.2, 0, Math.PI * 2);
    g.fill();
  }

  /** Line-of-sight cache for the world tank bars (tank id -> [time checked, visible]). */
  private readonly barSight = new Map<number, [number, boolean]>();

  /**
   * A small condition bar over every other tank the player can see within 150 m: friendly ones in the
   * team colour, the enemy's red. Hidden behind cover, farther off, or over the player's own tank; faded
   * near the crosshair while aiming so it never sits on the target.
   */
  private tankBars(b: Battle, cam: PerspectiveCamera): void {
    const g = this.g;
    const W = this.w, H = this.h;
    const from = cam.position;
    const ps = b.playerSoldier;
    const aiming = !!ps && ps.alive && !ps.inVehicle && ps.aiming;
    const top = new Vector3();
    const MAX = 150;
    for (const t of b.tanks) {
      if (!t.alive || t === b.playerTank) continue;
      top.copy(t.pos).setY(t.pos.y + t.spec.height + (t.commanderExposed ? 0.9 : 0.45));
      const dist = top.distanceTo(from);
      if (dist > MAX || dist < 3) continue;
      const s = this.project(top, cam);
      if (s.behind || s.x < 0 || s.x > W || s.y < 50 || s.y > H) continue;
      // line of sight, checked a few times a second per tank
      const now = b.time;
      let seen = this.barSight.get(t.id);
      if (!seen || now - seen[0] > 0.3 || now < seen[0]) {
        const mid = t.center.clone().setY(t.pos.y + t.spec.height * 0.8);
        const vis = b.world.col.lineOfSight(from, mid) || b.world.col.lineOfSight(from, t.center);
        seen = [now, vis];
        this.barSight.set(t.id, seen);
      }
      if (!seen[1]) continue;
      let alpha = clamp((MAX - dist) / 30, 0, 1);
      if (aiming) {
        const dx = Math.max(0, Math.abs(s.x - W / 2) - 30);
        const dy = Math.max(0, Math.abs(s.y - H / 2) - 10);
        alpha *= clamp((Math.hypot(dx, dy) - 20) / 30, 0.15, 1);
      }
      if (alpha <= 0.02) continue;
      const friend = t.faction === b.playerFaction;
      const h = tankHealth(t.spec, t.damage);
      const w = Math.round(clamp(64 - dist * 0.25, 34, 60));
      const bh = 5;
      const x0 = s.x - w / 2;
      const nameSize = 10;
      const name = t.spec.name.replace(/ \(.*\)$/, '').replace(' tankette', '').toUpperCase();
      const boxH = bh + nameSize + 4;
      const dy = this.placeLabel(x0, s.y - boxH, w, boxH, [-1]);
      const y = s.y - bh + dy;
      g.globalAlpha = alpha;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x0 - 1, y - 1, w + 2, bh + 2);
      g.fillStyle = friend ? FRIEND : RED;
      g.fillRect(x0, y, w * clamp(h, 0, 1), bh);
      if (dist < 90) this.text(name, s.x, y - 7, nameSize, friend ? FRIEND : '#e08a80', 'center', true);
      g.globalAlpha = 1;
    }
  }

  private tankHud(b: Battle, pc: PlayerController): void {
    const t = b.playerTank!;
    const g = this.g;
    const W = this.w, H = this.h;
    if (pc.sighting && pc.sight) {
      // Gunner's telescope (src/ui/gunsight.ts).
      const mgOnly = !t.spec.gunName;
      const m = t.currentMunition;
      const he = !!m && (m.kind === 'shellHE' || m.kind === 'cannonHE');
      let intent: { x: number; y: number } | null = null;
      if (!pc.gunLaid) {
        const p = this.project(pc.intentPoint, pc.camera);
        intent = p.behind ? { x: W / 2, y: H } : { x: p.x, y: p.y };
      }
      const cam = pc.camera;
      const vfov = (2 * Math.atan(Math.tan((cam.fov * DEG) / 2) / (cam.zoom || 1))) / DEG;
      drawGunsight(g, W, H, this.dpr, pc.sight, {
        vfovDeg: vfov,
        setRange: pc.setRange,
        autoRange: t.autoRange,
        reticleRange: pc.reticleRange,
        ammoName: mgOnly || !m ? t.mg.name : m.name,
        ammoScale: mgOnly || !m ? '' : he ? 'Sprgr.' : 'Pzgr.',
        gunElev: mgOnly ? null : (r) => pc.zero(t, false, r),
        mgElev: (r) => pc.zero(t, true, r),
        intent,
        ready: mgOnly ? t.mgAmmo > 0 : t.reloadProgress >= 1,
      });
    } else {
      // Where the gun actually points
      const { pos, dir } = t.muzzle();
      const p = pos.clone().addScaledVector(dir, Math.max(50, pc.aimRange));
      const s = this.project(p, pc.camera);
      if (!s.behind) {
        g.strokeStyle = 'rgba(236,228,204,0.9)';
        g.beginPath();
        g.arc(s.x, s.y, 7, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = 'rgba(236,228,204,0.6)';
      g.fillRect(W / 2 - 1, H / 2 - 1, 2, 2);
    }
    // Overall condition and module icons
    this.tankCondition(t, 24, H - 180);
    // Info panel
    this.text(t.spec.name.toUpperCase(), 24, H - 120, 14, INK, 'left', true);
    this.text(`${Math.round(Math.abs(t.drive.speed) * 3.6)} km/h${t.drive.speed < -0.2 ? ' R' : ''}`, 24, H - 100, 13, INK);
    if (t.spec.gunName) {
      t.munitions.forEach((m, i) => {
        this.text(`${i === t.ammoIndex ? '▶' : ' '} [${i + 1}] ${m.name}  ${t.ammo[i]}`, 24, H - 80 + i * 17, 12, i === t.ammoIndex ? INK : DIM);
      });
      this.bar(24, H - 40, 200, 7, t.reloadProgress, t.reloadProgress >= 1 ? '#8fb98f' : '#b9b08f');
      this.text(t.reloadProgress >= 1 ? 'READY' : 'LOADING', 232, H - 36, 11, DIM);
    }
    this.text(`MG ${t.mgAmmo}`, 24, H - 22, 11, DIM);
    // Module / crew status
    const d = t.damage;
    const mods: [string, number][] = [['ENGINE', d.engine], ['TRANSM.', d.transmission], ['TRACK L', d.trackL], ['TRACK R', d.trackR], ['GUN', d.gun], ['TURRET', d.turretRing], ['AMMO', d.ammoRack]];
    let y = H - 140;
    for (const [n, v] of mods) {
      this.text(`${n.padEnd(8)} ${v >= 0.99 ? 'OK' : v <= 0 ? 'DESTROYED' : 'DAMAGED'}`, W - 24, y, 11, v >= 0.99 ? DIM : v <= 0 ? RED : '#e0b060', 'right');
      y += 15;
    }
    t.spec.crew.forEach((r, i) => {
      const hp = d.crew[i];
      this.text(`${r.toUpperCase().padEnd(9)} ${hp > 0.99 ? 'OK' : hp <= 0 ? 'KIA' : 'WOUNDED'}`, W - 24, y, 11, hp > 0.99 ? DIM : hp <= 0 ? RED : '#e0b060', 'right');
      y += 15;
    });
    if (!canDrive(t.spec, d) && t.alive) this.text('IMMOBILISED', W / 2, H - 60, 16, RED, 'center', true);
    if (!canFire(t.spec, d) && t.alive && t.spec.gunName) this.text('GUN OUT OF ACTION', W / 2, H - 40, 14, RED, 'center', true);
    if (!crewAlive(t.spec, d, 'driver') && t.alive) this.text('DRIVER KNOCKED OUT', W / 2, H - 80, 13, RED, 'center');
    if (d.onFire) this.text('FIRE!', W / 2, H - 100, 18, RED, 'center', true);
    this.text(`[C] ${pc.tankCam.toUpperCase()} VIEW   [RMB] SIGHT   [SPACE] MG`, W / 2, H - 14, 11, DIM, 'center');
  }

  private airHud(b: Battle, pc: PlayerController, cam: PerspectiveCamera): void {
    const a = b.playerAircraft!;
    const s = a.state;
    const g = this.g;
    const W = this.w, H = this.h;
    const fwd = a.forward();
    // Gunsight / reflector sight in cockpit, boresight marker otherwise
    const conv = s.pos.clone().addScaledVector(fwd, a.spec.gunConvergence);
    const sp = this.project(conv, cam);
    if (!sp.behind && pc.airCam !== 'gunner') {
      g.strokeStyle = pc.airCam === 'cockpit' ? 'rgba(255,170,90,0.9)' : 'rgba(236,228,204,0.85)';
      g.beginPath();
      g.arc(sp.x, sp.y, pc.airCam === 'cockpit' ? 38 : 10, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(sp.x - 6, sp.y);
      g.lineTo(sp.x + 6, sp.y);
      g.moveTo(sp.x, sp.y - 6);
      g.lineTo(sp.x, sp.y + 6);
      g.stroke();
    }
    if (pc.airCam === 'gunner') {
      g.strokeStyle = 'rgba(236,228,204,0.85)';
      g.beginPath();
      g.arc(W / 2, H / 2, 24, 0, Math.PI * 2);
      g.stroke();
      this.text(`REAR GUN  ${a.gunners[0]?.ammo ?? 0}`, W / 2, H - 30, 13, INK, 'center', true);
    }
    // Enemy markers, filtered by the realism setting.
    const mode = settings.realismOptions.enemyMarkers;
    const RED_M = 'rgba(220,70,60,0.95)';
    if (mode !== 'none') {
      const groups: { x: number; y: number; kind: string; n: number; d: number }[] = [];
      for (const c of b.aircraft) {
        if (!c.alive || c.faction === b.playerFaction) continue;
        let pos: Vector3 | null = null;
        if (mode === 'all' && c.pos.distanceTo(s.pos) < 20000) pos = c.pos;
        else {
          const det = b.detected.get(c);
          if (det && b.time - det.t < (det.reported ? 45 : 12)) pos = b.time - det.t < 2 ? c.pos : det.pos;
        }
        if (!pos) continue;
        const sc = this.project(pos, cam);
        if (sc.behind) continue;
        const kind = c.spec.role === 'mediumBomber' || c.spec.role === 'lightBomber' || c.spec.role === 'diveBomber' ? 'bomber' : 'fighter';
        // Group contacts that overlap on screen (a formation far away) into one marker with a count.
        const near = groups.find((gr) => Math.hypot(gr.x - sc.x, gr.y - sc.y) < 26 && gr.kind === (c.state.onGround ? 'ground' : kind));
        if (near) near.n++;
        else groups.push({ x: sc.x, y: sc.y, kind: c.state.onGround ? 'ground' : kind, n: 1, d: pos.distanceTo(s.pos) });
      }
      for (const gr of groups) {
        const what = gr.n > 1 ? `${gr.n} ${gr.kind === 'bomber' ? 'BOMBERS' : gr.kind === 'ground' ? 'PARKED' : 'FIGHTERS'} ` : '';
        this.marker(gr.x, gr.y, gr.kind as 'fighter' | 'bomber' | 'ground', RED_M, `${what}${(gr.d / 1000).toFixed(1)} km`);
      }
      for (const gun of b.aaGuns) {
        if (!gun.alive || gun.faction === b.playerFaction) continue;
        const d = gun.center.distanceTo(s.pos);
        if (mode === 'detected' && d > 2500) continue;
        if (d > 12000) continue;
        const sc = this.project(gun.center, cam);
        if (!sc.behind) this.marker(sc.x, sc.y, 'aa', RED_M, 'FLAK');
      }
    }
    // Navigation waypoint: the raid while it is on, home afterwards (not in simulation mode).
    if (mode !== 'none') {
      let wp: Vector3 | null = null;
      let label = '';
      const homeRw = b.homeRunway(b.playerFaction, s.pos);
      const lowAmmo = a.spec.guns.length > 0 && a.gunAmmoLeft() < 40;
      if (b.awaitingLanding || lowAmmo || b.mission.result) {
        if (homeRw) {
          wp = new Vector3(homeRw.x, homeRw.y + 30, homeRw.z);
          label = `LAND ${((wp.distanceTo(s.pos)) / 1000).toFixed(1)} km`;
        }
      } else {
        const raid = b.aircraft.find((x) => x.alive && x.tag === 'bombers');
        if (raid) {
          const det = b.detected.get(raid);
          const p = mode === 'all' ? raid.pos : det ? det.pos : null;
          if (p) {
            wp = p;
            label = `${b.playerFaction === b.scenario.attacker ? 'ESCORT' : 'INTERCEPT'} ${(p.distanceTo(s.pos) / 1000).toFixed(1)} km`;
          }
        }
      }
      if (wp) {
        const sc = this.project(wp, cam);
        if (!sc.behind) this.marker(sc.x, sc.y, 'waypoint', '#f0d38a', label);
        this.edgeArrow(wp, cam, '#f0d38a', label);
      }
    }
    if (b.awaitingLanding) this.text('OBJECTIVES COMPLETE - RETURN TO BASE AND LAND', W / 2, 140, 15, '#f0d38a', 'center', true);
    if (!s.engineRunning && !s.crashed && !s.crashLanded && a.alive) {
      if (s.engineStarting > 0) this.text('STARTING ENGINE...', W / 2, H * 0.62, 16, '#f0d38a', 'center', true);
      else if (a.controls.engineOn === false) this.text(`ENGINE OFF - PRESS ${keyName('engine')} TO START`, W / 2, H * 0.62, 16, '#f0d38a', 'center', true);
    }
    if (s.crashLanded) this.text(s.ditched ? 'DITCHED' : 'CRASH-LANDED - AIRCRAFT LOST, PILOT ALIVE', W / 2, H * 0.4, 18, RED, 'center', true);

    // Instrument panel (bottom left)
    const x0 = 20, y0 = H - 170;
    const broken = s.damage.instruments < 0.5;
    g.fillStyle = 'rgba(16,16,14,0.72)';
    g.fillRect(x0, y0, 420, 155);
    g.strokeStyle = DIM;
    g.strokeRect(x0 + 0.5, y0 + 0.5, 419, 154);
    const dial = (cx: number, cy: number, label: string, value: string, frac: number, warn = false): void => {
      g.strokeStyle = DIM;
      g.beginPath();
      g.arc(cx, cy, 30, 0, Math.PI * 2);
      g.stroke();
      const ang = -Math.PI * 1.25 + clamp(frac, 0, 1) * Math.PI * 1.5;
      g.strokeStyle = warn ? RED : INK;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(ang) * 26, cy + Math.sin(ang) * 26);
      g.stroke();
      g.lineWidth = 1;
      this.text(label, cx, cy + 40, 10, DIM, 'center');
      this.text(value, cx, cy + 14, 11, INK, 'center', true);
    };
    const jam = (v: string): string => (broken ? '--' : v);
    dial(x0 + 45, y0 + 50, 'IAS km/h', jam(`${Math.round(s.iasKmh)}`), broken ? 0.3 : s.iasKmh / 700, s.iasKmh > a.spec.neverExceedKmh * 0.95);
    dial(x0 + 125, y0 + 50, 'ALT m', jam(`${Math.round(s.pos.y - b.world.heightAt(s.pos.x, s.pos.z))}`), broken ? 0.6 : ((s.pos.y % 1000) + 1000) % 1000 / 1000);
    dial(x0 + 205, y0 + 50, 'CLIMB m/s', jam(`${s.vel.y.toFixed(1)}`), broken ? 0.5 : 0.5 + s.vel.y / 40);
    // Artificial horizon
    const hx = x0 + 300, hy = y0 + 50;
    g.save();
    g.beginPath();
    g.arc(hx, hy, 32, 0, Math.PI * 2);
    g.clip();
    g.translate(hx, hy);
    g.rotate(-bankDeg(s.quat) * DEG);
    const p = pitchDeg(fwd);
    g.fillStyle = '#4b6a86';
    g.fillRect(-50, -60 + p, 100, 60);
    g.fillStyle = '#6a5034';
    g.fillRect(-50, p, 100, 60);
    g.strokeStyle = '#ddd';
    g.beginPath();
    g.moveTo(-40, p);
    g.lineTo(40, p);
    g.stroke();
    g.restore();
    g.strokeStyle = '#f0c040';
    g.beginPath();
    g.moveTo(hx - 18, hy);
    g.lineTo(hx - 6, hy);
    g.moveTo(hx + 6, hy);
    g.lineTo(hx + 18, hy);
    g.stroke();
    this.text('HORIZON', hx, hy + 40, 10, DIM, 'center');
    dial(x0 + 380, y0 + 50, 'ENG °C', `${Math.round(s.engineTemp)}`, (s.engineTemp - 40) / 90, s.engineTemp > 110);
    // Bottom row
    const ty = y0 + 115;
    this.text(`THR ${Math.round(a.controls.throttle * 100)}%`, x0 + 12, ty, 12, INK, 'left', true);
    this.text(`FUEL ${Math.round(s.fuelKg)} kg`, x0 + 112, ty, 12, s.fuelKg < 40 ? RED : INK);
    this.text(`HDG ${Math.round(s.quat ? compassHeadingDeg(fwd) : 0).toString().padStart(3, '0')}`, x0 + 232, ty, 12, INK);
    this.text(`G ${s.gLoad.toFixed(1)}`, x0 + 330, ty, 12, s.gLoad > a.spec.gLimit * 0.85 ? RED : INK);
    const gear = a.spec.retractableGear ? (s.gearFraction > 0.95 ? 'GEAR DN' : s.gearFraction < 0.05 ? 'GEAR UP' : 'GEAR ...') : 'FIXED GEAR';
    const flaps = a.spec.flaps ? `FLAPS ${['UP', 'T/O', 'LAND'][a.controls.flaps]}` : '';
    this.text(`${gear}   ${flaps}   AMMO ${a.gunAmmoLeft()}   BOMBS ${a.bombsLeft()}`, x0 + 12, ty + 20, 11, DIM);
    // Warnings
    if (s.stalled && !s.onGround) this.text('STALL', W / 2, H * 0.3, 22, RED, 'center', true);
    else if (s.alphaDeg > a.aero.alphaStall / DEG * 0.85 && !s.onGround) this.text('STALL WARNING', W / 2, H * 0.3, 16, '#e0b060', 'center', true);
    if (s.damage.onFire) this.text('ENGINE FIRE', W / 2, H * 0.3 + 26, 18, RED, 'center', true);
    if (!s.engineRunning && !s.crashed && !s.onGround && a.controls.engineOn) this.text('ENGINE STOPPED', W / 2, H * 0.3 + 48, 16, RED, 'center', true);
    const dmg: string[] = [];
    if (s.damage.wingL < 0.7) dmg.push('L WING');
    if (s.damage.wingR < 0.7) dmg.push('R WING');
    if (s.damage.tail < 0.7) dmg.push('TAIL');
    if (s.damage.engine < 0.7) dmg.push('ENGINE');
    if (s.damage.fuelLeak > 0) dmg.push('FUEL LEAK');
    if (s.damage.propeller < 0.6) dmg.push('PROPELLER');
    if (s.damage.oilLeak > 0) dmg.push(`OIL ${Math.round(s.oilLevel * 100)}%`);
    if (s.damage.coolantLeak > 0) dmg.push(`COOLANT ${Math.round(s.coolantLevel * 100)}%`);
    if (s.damage.gearL <= 0 || s.damage.gearR <= 0) dmg.push('GEAR');
    if (s.damage.hydraulics < 0.25) dmg.push('HYDRAULICS');
    if (broken) dmg.push('INSTRUMENTS');
    if (s.damage.pilot < 0.7) dmg.push('PILOT WOUNDED');
    if (s.damage.wingLDetached || s.damage.wingRDetached) dmg.push('WING LOST');
    if (dmg.length) this.text(`DAMAGE: ${dmg.join(' · ')}`, W - 24, H - 40, 12, '#e0b060', 'right', true);
    this.text(`[C] ${pc.airCam.toUpperCase()}  [RMB] LOOK  SHIFT/CTRL THROTTLE  [G] GEAR  [V] FLAPS  [B] BOMB`, W / 2, H - 14, 11, DIM, 'center');
  }
}
