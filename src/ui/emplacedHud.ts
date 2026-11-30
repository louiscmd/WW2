// HUD for an emplaced weapon the player serves: belt and rounds, barrel heat or jacket water, belt or
// barrel change in progress, the sight's range setting, and the sight picture (open sights of the Polish
// guns, the MGZ 34 optical sight of the German MG 34 on its Lafette).
import { BARREL_JAM_C, BARREL_WARN_C } from '../sim/emplaced';
import { ringLeadAngle } from '../sim/antiair';
import { keyName, settings } from '../core/settings';
import type { EmplacedGun } from '../entities/emplacedGun';

const FONT = '"Courier New", Courier, monospace';
const INK = 'rgba(236, 228, 204, 0.95)';
const DIM = 'rgba(236, 228, 204, 0.55)';
const RED = '#c8433a';
const AMBER = '#cfa052';

function text(g: CanvasRenderingContext2D, t: string, x: number, y: number, size = 14, color = INK, align: CanvasTextAlign = 'left', bold = false): void {
  g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillText(t, x + 1, y + 1);
  g.fillStyle = color;
  g.fillText(t, x, y);
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frac: number, color: string): void {
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(x, y, w, h);
  g.fillStyle = color;
  g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
  g.strokeStyle = DIM;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

const WORK: Record<string, string> = { belt: 'CHANGING BELT', barrel: 'CHANGING BARREL', water: 'REFILLING JACKET', stoppage: 'CLEARING STOPPAGE' };

/** Ring radii (radians) of an anti-aircraft ring sight for a range, cached per gun and range. */
const ringCache = new Map<string, number[]>();
/** Target speeds the rings are drawn for, km/h. */
const RING_KMH = [150, 300, 450];

/**
 * Anti-aircraft ring sight: a centre bead and rings laid off for aircraft crossing at 150, 300 and 450 km/h at
 * the range set on the sight. The layer puts an aircraft crossing his line on the ring for its speed, its
 * nose toward the centre, so the shells meet it; one flying straight at him or away he aims at directly.
 */
function ringSight(g: CanvasRenderingContext2D, gun: EmplacedGun, W: number, H: number): void {
  const cx = W / 2, cy = H / 2;
  const range = Math.max(400, gun.sightRange);
  const key = `${gun.spec.id}@${range}`;
  let rings = ringCache.get(key);
  if (!rings) {
    rings = RING_KMH.map((k) => ringLeadAngle(gun.munition, gun.spec.muzzleVelocity, k / 3.6, range));
    ringCache.set(key, rings);
  }
  // pixels per radian of the sight view (vertical field of view = sightFov)
  const ppr = H / 2 / Math.tan((gun.spec.sightFov * Math.PI) / 360);
  g.strokeStyle = 'rgba(18,18,16,0.9)';
  g.fillStyle = 'rgba(18,18,16,0.9)';
  g.lineWidth = 2;
  for (const a of rings) {
    g.beginPath();
    g.arc(cx, cy, Math.tan(a) * ppr, 0, Math.PI * 2);
    g.stroke();
  }
  // cross wires to the outer ring and the bead
  const r = Math.tan(rings[rings.length - 1]) * ppr;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(cx - r, cy);
  g.lineTo(cx + r, cy);
  g.moveTo(cx, cy - r);
  g.lineTo(cx, cy + r);
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, 3, 0, Math.PI * 2);
  g.fill();
  rings.forEach((a, i) => text(g, `${RING_KMH[i]}`, cx + Math.tan(a) * ppr * 0.71 + 4, cy - Math.tan(a) * ppr * 0.71 - 4, 11, 'rgba(18,18,16,0.9)'));
}

/** Sight picture when looking through the sight (right mouse). */
function sightPicture(g: CanvasRenderingContext2D, gun: EmplacedGun, W: number, H: number): void {
  const cx = W / 2, cy = H / 2;
  if (gun.spec.antiAircraft) {
    ringSight(g, gun, W, H);
    return;
  }
  if (gun.spec.sightFov < 30) {
    // MGZ 34: round optical field, a pointed post and a horizontal line with mil marks
    const r = H * 0.4;
    g.fillStyle = '#000';
    g.beginPath();
    g.rect(0, 0, W, H);
    g.arc(cx, cy, r, 0, Math.PI * 2, true);
    g.fill();
    g.strokeStyle = 'rgba(10,10,10,0.9)';
    g.fillStyle = 'rgba(10,10,10,0.9)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx - r, cy);
    g.lineTo(cx - 14, cy);
    g.moveTo(cx + 14, cy);
    g.lineTo(cx + r, cy);
    g.stroke();
    g.lineWidth = 1;
    for (let i = -6; i <= 6; i++) {
      if (i === 0) continue;
      const x = cx + i * r * 0.12;
      g.beginPath();
      g.moveTo(x, cy);
      g.lineTo(x, cy + (i % 2 === 0 ? 9 : 5));
      g.stroke();
    }
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx - 5, cy + r * 0.5);
    g.lineTo(cx + 5, cy + r * 0.5);
    g.closePath();
    g.fill();
    g.fillRect(cx - 4, cy + r * 0.5, 8, r * 0.5);
  } else {
    // open sights: rear leaf notch and front post (the post's tip is the point of aim)
    g.fillStyle = 'rgba(18,18,16,0.92)';
    g.fillRect(cx - 2.5, cy, 5, H * 0.09);
    g.beginPath();
    g.moveTo(cx - 2.5, cy);
    g.lineTo(cx, cy - 4);
    g.lineTo(cx + 2.5, cy);
    g.fill();
    const top = cy + H * 0.02;
    g.fillRect(cx - W * 0.22, top, W * 0.22 - 14, H * 0.05);
    g.fillRect(cx + 14, top, W * 0.22 - 14, H * 0.05);
    g.beginPath();
    g.moveTo(cx - 14, top);
    g.lineTo(cx - 6, top + H * 0.05);
    g.lineTo(cx + 6, top + H * 0.05);
    g.lineTo(cx + 14, top);
    g.fill();
  }
}

/** Draws the gun HUD (bottom right) and, when sighting, the sight picture. */
export function drawEmplacedHud(g: CanvasRenderingContext2D, gun: EmplacedGun, W: number, H: number, sighting: boolean, time: number): void {
  const spec = gun.spec;
  const m = gun.mech;
  if (sighting) sightPicture(g, gun, W, H);
  else if (settings.realismOptions.crosshair) {
    g.fillStyle = 'rgba(236,228,204,0.8)';
    g.fillRect(W / 2 - 1, H / 2 - 1, 2, 2);
  }
  const x = W - 300, y0 = H - 150;
  g.fillStyle = 'rgba(16,16,12,0.55)';
  g.fillRect(x - 12, y0 - 20, 292, 158);
  text(g, spec.name.toUpperCase(), x, y0, 14, INK, 'left', true);
  text(g, spec.mount, x, y0 + 16, 11, DIM);
  text(g, `${m.ammo}`, x, y0 + 46, 30, m.ammo === 0 ? RED : INK, 'left', true);
  text(g, `/ ${spec.beltRounds}   ${spec.clips ? (spec.beltRounds <= 5 ? 'clips' : 'magazines') : 'belts'} ${m.belts}`, x + 64, y0 + 52, 12, DIM);
  bar(g, x, y0 + 66, 264, 7, m.ammo / spec.beltRounds, m.ammo < spec.beltRounds * 0.15 ? RED : '#b9b08f');
  const h = m.heat;
  if (spec.cooling === 'water') {
    const boiling = h.waterL > 0 && h.tempC >= 99;
    const frac = spec.waterL > 0 ? h.waterL / spec.waterL : 0;
    text(g, 'WATER', x, y0 + 88, 11, DIM);
    bar(g, x + 52, y0 + 83, 150, 9, frac, frac < 0.25 ? RED : '#7f9bb0');
    const state = h.waterL <= 0 ? 'DRY!' : boiling ? 'BOILING' : `${Math.round(h.tempC)} C`;
    text(g, `${state}  cans ${m.waterCans}`, x + 210, y0 + 88, 11, h.waterL <= 0 ? RED : boiling ? AMBER : DIM);
  } else {
    const warn = h.tempC > BARREL_WARN_C;
    text(g, 'BARREL', x, y0 + 88, 11, DIM);
    bar(g, x + 52, y0 + 83, 150, 9, h.tempC / 700, h.tempC > BARREL_JAM_C || h.worn ? RED : warn ? AMBER : '#b9b08f');
    text(g, `${Math.round(h.tempC)} C  spare ${h.spares.length}`, x + 210, y0 + 88, 11, warn ? AMBER : DIM);
  }
  text(g, spec.antiAircraft ? `RINGS SET FOR ${Math.max(400, gun.sightRange)} m` : `SIGHT ${gun.sightRange} m`, x, y0 + 108, 12, INK, 'left', true);
  if (gun.loader?.alive) text(g, `No. 2: ${gun.loader.name}`, x + 130, y0 + 108, 11, DIM);
  if (m.busy) {
    text(g, `${m.busy === 'belt' && spec.clips ? 'LOADING' : WORK[m.busy]}...`, W / 2, H * 0.62, 16, AMBER, 'center', true);
    bar(g, W / 2 - 90, H * 0.62 + 14, 180, 6, m.busyPhase, AMBER);
  } else if (m.ammo === 0) {
    const feed = spec.clips ? (spec.beltRounds <= 5 ? 'clip' : 'magazine') : 'belt';
    text(g, m.belts > 0 ? `${feed.toUpperCase()} EMPTY  [${keyName('reload')}] new ${feed}` : 'OUT OF AMMUNITION', W / 2, H * 0.62, 16, RED, 'center', true);
  } else if (m.needsService) {
    const blink = 0.6 + 0.4 * Math.sin(time * 6);
    g.globalAlpha = blink;
    text(g, spec.cooling === 'air' ? `BARREL HOT  [${keyName('camera')}] change barrel` : `JACKET LOW  [${keyName('camera')}] refill water`, W / 2, H * 0.62, 15, AMBER, 'center', true);
    g.globalAlpha = 1;
  }
  const svc = spec.cooling === 'air' ? 'barrel' : 'water';
  const feedKey = spec.clips ? (spec.beltRounds <= 5 ? 'clip' : 'magazine') : 'belt';
  text(g, `LMB fire · RMB sight · wheel range · ${keyName('reload')} ${feedKey} · ${keyName('camera')} ${svc} · ${keyName('interact')} leave`, W / 2, H - 18, 11, DIM, 'center');
}
