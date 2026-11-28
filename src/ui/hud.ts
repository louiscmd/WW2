// In-game HUD drawn on a 2D canvas: compass, objectives with world markers, health/ammo, crosshair,
// hit markers, kill feed, aircraft instruments, tank sight and module status.
import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, compassHeadingDeg, DEG, pitchDeg, bankDeg } from '../core/math';
import { keyName, settings } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { canDrive, canFire, crewAlive } from '../sim/armor';
import type { Battle } from '../game/battle';
import type { PlayerController } from '../game/player';
import type { Soldier } from '../entities/soldier';

const FONT = '"Courier New", Courier, monospace';
const INK = 'rgba(236, 228, 204, 0.95)';
const DIM = 'rgba(236, 228, 204, 0.55)';
const PL_COL = '#d9d4c7';
const DE_COL = '#9aa59a';
const RED = '#c8433a';

export class Hud {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  fps = 0;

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

  private project(p: Vector3, cam: PerspectiveCamera): { x: number; y: number; behind: boolean } {
    const v = p.clone().project(cam);
    const behind = v.z > 1;
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, behind };
  }

  draw(b: Battle, pc: PlayerController, cam: PerspectiveCamera): void {
    this.clear();
    const g = this.g;
    const W = this.w, H = this.h;
    if (b.net) {
      const r = b.net.room;
      this.text(`ONLINE  ${r.code}  ·  ${r.players.size} player${r.players.size === 1 ? '' : 's'}${r.isHost ? '  ·  HOST' : ''}`, 20, 22, 11, '#cfe3b0', 'left', true);
    }
    // Compass
    const fwd = cam.getWorldDirection(new Vector3());
    const heading = compassHeadingDeg(fwd.clone().setY(0).normalize());
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(W / 2 - 220, 10, 440, 26);
    for (let d = -110; d <= 110; d += 5) {
      const hd = Math.round((heading + d) / 5) * 5;
      const x = W / 2 + (hd - heading) * 2;
      if (x < W / 2 - 215 || x > W / 2 + 215) continue;
      const n = ((hd % 360) + 360) % 360;
      g.fillStyle = DIM;
      g.fillRect(x, 12, 1, n % 15 === 0 ? 8 : 4);
      if (n % 45 === 0) this.text(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][n / 45], x, 28, 12, INK, 'center', true);
    }
    this.text(`${Math.round(heading).toString().padStart(3, '0')}`, W / 2, 46, 12, INK, 'center');

    this.objectives(b, cam);
    this.killFeed(b);
    this.radioLog(b);
    if (b.playerSoldier && !b.playerSoldier.inVehicle) this.infantry(b, pc);
    else if (b.playerVehicle) this.vehicleHud(b, pc);
    else if (b.playerTank) this.tankHud(b, pc);
    else if (b.playerAircraft) this.airHud(b, pc, cam);

    if (b.hitMarker > 0) {
      g.strokeStyle = `rgba(255,255,255,${b.hitMarker * 4})`;
      g.lineWidth = 2;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.beginPath();
        g.moveTo(W / 2 + dx * 6, H / 2 + dy * 6);
        g.lineTo(W / 2 + dx * 13, H / 2 + dy * 13);
        g.stroke();
      }
      g.lineWidth = 1;
    }
    if (b.time - b.hitTextTime < 1.6 && b.hitText) this.text(b.hitText.toUpperCase(), W / 2, H / 2 + 60, 16, '#f0d38a', 'center', true);
    if (pc.interactHint) this.text(pc.interactHint, W / 2, H * 0.68, 15, INK, 'center', true);
    if (pc.interaction) this.prompt(keyName('interact'), pc.interaction.label, pc.interaction.enabled, pc.interaction.reason, H * 0.66);
    if (pc.healOption) this.prompt(keyName('heal'), pc.healOption.label, pc.healOption.enabled, pc.healOption.reason, H * 0.66 + (pc.interaction ? 38 : 0));
    if (settings.showFps) this.text(`${this.fps.toFixed(0)} FPS  ${b.projectiles.count} proj`, W - 10, H - 14, 12, DIM, 'right');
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
    const slots: { label: string; count: string; icon: (x: number, y: number) => void; has: boolean }[] = [
      { label: short(s.weapons[0].spec.name), count: `${s.weapons[0].ammo}/${s.weapons[0].reserve}`, icon: (x, y) => this.iconGun(x, y, s.weapons[0].spec.category), has: true },
      { label: s.weapons[1] ? short(s.weapons[1].spec.name) : '—', count: s.weapons[1] ? `${s.weapons[1].ammo}/${s.weapons[1].reserve}` : '', icon: (x, y) => this.iconGun(x, y, s.weapons[1]?.spec.category ?? 'pistol'), has: s.weapons.length > 1 },
      { label: s.grenadeId === 'stg24' ? 'Stg. 24' : s.grenadeId === 'wz24' ? 'wz. 24' : 'wz. 33', count: `×${s.grenades}`, icon: (x, y) => this.iconGrenade(x, y, s.grenadeId === 'stg24'), has: s.grenades > 0 },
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
    this.text(`POLSKA ${m.tickets[Faction.Poland]}`, W / 2 - 70, 66, 13, PL_COL, 'right', true);
    this.text(`${m.tickets[Faction.Germany]} DEUTSCHLAND`, W / 2 + 70, 66, 13, DE_COL, 'left', true);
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
    // World markers for zones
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
      this.text(`◆ ${z.def.name}`, s.x, s.y, 13, z.contested ? RED : INK, 'center', true);
      this.text(`${verb} ${dist} m`, s.x, s.y + 15, 11, DIM, 'center');
    }
    // Friendly markers (realism option)
    if (settings.realismOptions.friendlyMarkers) {
      for (const c of b.combatants()) {
        if (!c.alive || c.faction !== b.playerFaction || b.isPlayer(c)) continue;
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
    if (!s.alive) return;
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
    // Health and status
    const inj = s.injury;
    this.text(`${s.name.toUpperCase()}  —  ${s.cls !== undefined ? ['RIFLEMAN', 'MEDIC', 'MACHINE GUNNER', 'SNIPER', 'ENGINEER', 'ANTI-TANK', 'SQUAD LEADER'][s.cls] : ''}`, 24, H - 92, 13, DIM);
    this.bar(24, H - 78, 220, 12, inj.health / inj.maxHealth, inj.health < 35 ? RED : '#b9b08f');
    this.text(`${Math.ceil(inj.health)}`, 252, H - 72, 13, INK);
    const status: string[] = [];
    if (inj.bleedPerSecond > 0) status.push(`BLEEDING [B] bandage (${s.bandages})`);
    if (inj.legWound) status.push('LEG WOUND');
    if (inj.armWound) status.push('ARM WOUND');
    if (s.stance === 'crouch') status.push('CROUCHED');
    if (s.stance === 'prone') status.push('PRONE');
    if (s.busy > 0) status.push(`${s.busyLabel.toUpperCase()}...`);
    this.text(status.join('   '), 24, H - 54, 12, inj.bleedPerSecond > 0 ? RED : DIM, 'left', true);
    this.inventory(b, pc, s);
    // Suppression and damage vignette
    const sup = inj.suppression;
    if (sup > 0.05 || inj.health < 40) {
      const grad = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, inj.health < 40 ? `rgba(90,0,0,${0.5 - inj.health / 100})` : `rgba(0,0,0,${sup * 0.6})`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }
    // Damage direction indicator
    if (b.time - s.lastHitTime < 1.5) {
      const fwd = s.forwardFlat();
      const d = s.lastDamageDir;
      const ang = Math.atan2(d.x * fwd.z - d.z * fwd.x, d.x * fwd.x + d.z * fwd.z);
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(-ang);
      g.fillStyle = `rgba(200,40,30,${0.8 - (b.time - s.lastHitTime) / 2})`;
      g.beginPath();
      g.moveTo(-18, -110);
      g.lineTo(18, -110);
      g.lineTo(0, -128);
      g.fill();
      g.restore();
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
      g.stroke();
      g.lineWidth = 1;
    }
  }

  private tankHud(b: Battle, pc: PlayerController): void {
    const t = b.playerTank!;
    const g = this.g;
    const W = this.w, H = this.h;
    const gunner = pc.sightZoom || pc.tankCam === 'gunner';
    if (gunner) {
      // Gunner's sight: circular vignette, reticle with range marks.
      g.fillStyle = 'rgba(0,0,0,0.92)';
      g.beginPath();
      g.rect(0, 0, W, H);
      g.arc(W / 2, H / 2, H * 0.45, 0, Math.PI * 2, true);
      g.fill();
      g.strokeStyle = 'rgba(20,20,20,0.9)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(W / 2 - 120, H / 2);
      g.lineTo(W / 2 - 12, H / 2);
      g.moveTo(W / 2 + 12, H / 2);
      g.lineTo(W / 2 + 120, H / 2);
      g.moveTo(W / 2, H / 2 - 12);
      g.lineTo(W / 2 - 10, H / 2 - 28);
      g.moveTo(W / 2, H / 2 - 12);
      g.lineTo(W / 2 + 10, H / 2 - 28);
      g.stroke();
      for (let i = 1; i <= 6; i++) {
        const y = H / 2 + i * 14;
        g.beginPath();
        g.moveTo(W / 2 - 6, y);
        g.lineTo(W / 2 + 6, y);
        g.stroke();
        this.text(`${i * 2}`, W / 2 + 12, y, 10, 'rgba(20,20,20,0.9)');
      }
      g.lineWidth = 1;
      this.text(`${Math.round(pc.aimRange)} m`, W / 2, H / 2 + H * 0.4, 14, '#e0d8b0', 'center', true);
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
