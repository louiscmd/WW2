// Tank gunner's telescope: the optic field, the nation's reticle, the range drum and the readouts, drawn on
// the HUD canvas (which already renders at the device pixel ratio, so every line stays sharp at any zoom).
//
// What the sights are based on (from memory of period manuals and photographs; no reference was downloaded):
// - German Turmzielfernrohre (T.Z.F. 2 in the Pz.Kpfw. I, T.Z.F. 4 in the Pz.Kpfw. II, T.Z.F. 5a in the
//   Pz.Kpfw. III, T.Z.F. 5b in the Pz.Kpfw. IV): 2.5x, roughly 25-28 degree true field. The graticule is a large aiming triangle whose apex is the
//   point of aim, with three smaller triangles either side; apexes 4 Strich apart (1 Strich = 1/6400 of a circle,
//   about 1 m at 1000 m), used for lead and for judging target width. Range is set on a ring (drum) engraved
//   with one scale per ammunition type (Pzgr. / Sprgr. and M.G.) read against a fixed index at the top of the field.
// - Polish 7TP / Vickers E / TKS: the exact graticule of these sights is not documented here. What is drawn is a
//   plausible inter-war pattern: a crosshair with a centre gap, a mil scale in tysięczne (1/6000 of a circle) on
//   the horizontal, and a sliding range scale (hundreds of metres) per weapon read against a fixed index. All range
//   graduations are placed from the real trajectory of the round in this game, so they are exact for its ballistics.
// - US Telescope M70F (M4 Sherman, in the M34A1 gun mount beside the 75 mm M3): 3x, about 12 degree field. The
//   graticule hangs from the aiming point at the top centre: a horizontal deflection (lead) line with a mark every
//   5 mils (1 mil = 1/6400 of a circle) and a vertical range line below it with a cross line every 100 yards,
//   numbered in hundreds every 200 (the range is held, not set: the gunner lays the line for the range on the
//   target). Drawn at true angular scale; the range lines follow the round loaded (as the separate APC and HE
//   scales of the real graticule did).
// Magnification and field below are the commonly quoted figures; the Polish ones are an estimate.

export interface SightSpec {
  /** Designation shown on the HUD. */
  label: string;
  nation: 'de' | 'pl' | 'us';
  magnification: number;
  /** True field of view across the optic circle, degrees. */
  fieldDeg: number;
  /** Highest gun graduation on the range scale, metres. */
  gunMaxM: number;
  /** Highest machine-gun graduation, metres. */
  mgMaxM: number;
}

const SIGHTS: Record<string, SightSpec> = {
  pz1b: { label: 'T.Z.F. 2', nation: 'de', magnification: 2.5, fieldDeg: 28, gunMaxM: 0, mgMaxM: 800 },
  pz2c: { label: 'T.Z.F. 4', nation: 'de', magnification: 2.5, fieldDeg: 25, gunMaxM: 1200, mgMaxM: 800 },
  pz3e: { label: 'T.Z.F. 5a', nation: 'de', magnification: 2.5, fieldDeg: 25, gunMaxM: 1400, mgMaxM: 800 },
  pz4c: { label: 'T.Z.F. 5b', nation: 'de', magnification: 2.5, fieldDeg: 25, gunMaxM: 2000, mgMaxM: 800 },
  '7tp': { label: 'CELOWNIK LUNETOWY', nation: 'pl', magnification: 2.5, fieldDeg: 22, gunMaxM: 1400, mgMaxM: 1000 },
  vickers_e: { label: 'CELOWNIK LUNETOWY', nation: 'pl', magnification: 2, fieldDeg: 24, gunMaxM: 1200, mgMaxM: 1000 },
  tks: { label: 'CELOWNIK LUNETOWY', nation: 'pl', magnification: 2.5, fieldDeg: 22, gunMaxM: 0, mgMaxM: 1000 },
  m4a1: { label: 'TELESCOPE M70F', nation: 'us', magnification: 3, fieldDeg: 12, gunMaxM: 2700, mgMaxM: 1100 },
  m4a1dd: { label: 'TELESCOPE M70F', nation: 'us', magnification: 3, fieldDeg: 12, gunMaxM: 2700, mgMaxM: 1100 },
  m4a2: { label: 'TELESCOPE M70F', nation: 'us', magnification: 3, fieldDeg: 12, gunMaxM: 2700, mgMaxM: 1100 },
};

export function sightFor(tankId: string, side: 'de' | 'pl' | 'us'): SightSpec {
  return SIGHTS[tankId] ?? { label: side === 'de' ? 'T.Z.F.' : 'CELOWNIK', nation: side, magnification: 2.5, fieldDeg: 25, gunMaxM: 1200, mgMaxM: 800 };
}

/** Radius of the optic circle as a fraction of the screen height. */
export const SIGHT_RADIUS = 0.46;

/** Vertical camera field of view (degrees) that makes the optic circle show exactly the sight's true field. */
export function sightVerticalFov(spec: SightSpec): number {
  const t = Math.tan((spec.fieldDeg / 2) * (Math.PI / 180)) / (2 * SIGHT_RADIUS);
  return (2 * Math.atan(t) * 180) / Math.PI;
}

export interface SightView {
  /** Effective vertical field of view of the camera, degrees (fov with zoom applied). */
  vfovDeg: number;
  /** Range set on the drum, metres. */
  setRange: number;
  /** The gun superelevates by itself (arcade). */
  autoRange: boolean;
  /** Distance to whatever is under the aiming mark, metres (0 = nothing within 1500 m). */
  reticleRange: number;
  /** Name of the round loaded, e.g. "3.7 cm Pzgr.". */
  ammoName: string;
  /** Scale name for the loaded round: 'Pzgr.' (armour-piercing) or 'Sprgr.' (high explosive). */
  ammoScale: 'Pzgr.' | 'Sprgr.' | '';
  /** Superelevation (radians) for the gun's loaded round / the machine gun at a range. */
  gunElev: ((rangeM: number) => number) | null;
  mgElev: (rangeM: number) => number;
  /** Screen position of where the player wants the gun laid, null when it is on target. */
  intent: { x: number; y: number } | null;
  ready: boolean;
}

const INK = '#0c0c0a';
const HALO = 'rgba(232, 226, 200, 0.55)';

/** Black engraving with a thin light halo, centred on (x, y). */
function haloText(g: CanvasRenderingContext2D, t: string, x: number, y: number, font: string): void {
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = HALO;
  g.strokeText(t, x, y);
  g.fillStyle = INK;
  g.fillText(t, x, y);
}

export function drawGunsight(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, spec: SightSpec, v: SightView): void {
  const cx = W / 2, cy = H / 2;
  const R = H * SIGHT_RADIUS;
  const pxPerRad = (H / 2) / Math.tan((v.vfovDeg / 2) * (Math.PI / 180));
  const px = (x: number): number => Math.round(x * dpr) / dpr;
  const hair = 1 / dpr;

  // --- Optic field: warm glass tint, darkening toward the edge, black housing around it ---------------
  g.save();
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.fillStyle = 'rgba(70, 60, 25, 0.06)';
  g.fill();
  const edge = g.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(0.8, 'rgba(0,0,0,0.28)');
  edge.addColorStop(1, 'rgba(0,0,0,0.88)');
  g.fillStyle = edge;
  g.fill();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.arc(cx, cy, R, 0, Math.PI * 2, true);
  g.fillStyle = '#060605';
  g.fill();
  // Eyepiece rim: rubber cup and a thin bright edge of the field stop.
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(40, 38, 32, 1)';
  g.beginPath();
  g.arc(cx, cy, R + 2, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = hair;
  g.strokeStyle = 'rgba(150, 140, 110, 0.35)';
  g.beginPath();
  g.arc(cx, cy, R + 0.5, 0, Math.PI * 2);
  g.stroke();

  // Everything engraved on the graticule stays inside the field stop.
  g.beginPath();
  g.arc(cx, cy, R - 1, 0, Math.PI * 2);
  g.clip();
  if (spec.nation === 'de') germanGraticule(g, cx, cy, R, pxPerRad, px, hair, spec, v);
  else if (spec.nation === 'us') usGraticule(g, cx, cy, R, pxPerRad, px, hair, spec, v);
  else polishGraticule(g, cx, cy, R, pxPerRad, px, hair, spec, v);

  // Where the gun is being laid to while the turret is still traversing.
  if (v.intent) {
    let { x, y } = v.intent;
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy), lim = R * 0.9;
    if (d > lim) {
      x = cx + (dx / d) * lim;
      y = cy + (dy / d) * lim;
    }
    g.strokeStyle = 'rgba(30, 24, 10, 0.75)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.closePath();
    g.stroke();
  }
  g.restore();

  // --- Readouts on the housing, outside the field ----------------------------------------------------
  // Readouts beside the optic; on a narrow screen they hug the screen edges instead.
  let lx = cx - R - 22, la: CanvasTextAlign = 'right';
  if (lx < 190) {
    lx = 12;
    la = 'left';
  }
  let rx = cx + R + 22, ra: CanvasTextAlign = 'left';
  if (W - rx < 160) {
    rx = W - 12;
    ra = 'right';
  }
  const label = (t: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign, bold = false): void => {
    g.font = `${bold ? 'bold ' : ''}${size}px "Courier New", Courier, monospace`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(t, x, y);
  };
  const ink = 'rgba(236, 228, 204, 0.92)', dim = 'rgba(236, 228, 204, 0.5)';
  label(spec.label, lx, cy - 40, 13, ink, la, true);
  label(`${spec.magnification}×  ${spec.fieldDeg}°`, lx, cy - 22, 12, dim, la);
  label(v.ammoName, lx, cy + 4, 12, ink, la);
  label(v.ready ? 'LOADED' : 'LOADING', lx, cy + 22, 12, v.ready ? 'rgba(170, 205, 150, 0.95)' : '#e0b060', la, true);
  label('RANGE', rx, cy - 40, 11, dim, ra);
  label(v.reticleRange > 0 ? `${Math.round(v.reticleRange / 10) * 10} m` : '---', rx, cy - 22, 18, ink, ra, true);
  label(v.autoRange ? 'SIGHT AUTO' : `SIGHT SET ${v.setRange} m`, rx, cy + 4, 12, ink, ra);
  if (!v.autoRange) label('WHEEL  +/- 100 m', rx, cy + 22, 11, dim, ra);
  if (v.intent) label('TURRET TRAVERSING', cx, cy + R - 22, 12, 'rgba(236, 228, 204, 0.8)', 'center', true);
}

/** T.Z.F. pattern: aiming triangle, side triangles every 4 Strich, rotating range drum at the top. */
function germanGraticule(
  g: CanvasRenderingContext2D, cx: number, cy: number, R: number, pxPerRad: number, px: (x: number) => number, _hair: number,
  spec: SightSpec, v: SightView,
): void {
  const strich = ((2 * Math.PI) / 6400) * pxPerRad;
  // At true angular scale the 4-Strich aiming triangle is only ~5 px tall on a laptop screen, too small to read.
  // The pattern keeps its proportions (side triangles every 4 units, half the size of the centre one) but its unit
  // grows so the main triangle is 12 % of the field radius tall (about 40 px on a 768 px high screen, the side
  // triangles 20 px) and the row of seven spans a little over a third of the field, as in photographs of the
  // T.Z.F. graticule; never below 3.5 px a unit on very small windows.
  const unit = Math.max(strich, 0.03 * R, 3.5);
  const tri = (x: number, h: number, w: number): void => {
    g.beginPath();
    g.moveTo(x, cy);
    g.lineTo(x + w / 2, cy + h);
    g.lineTo(x - w / 2, cy + h);
    g.closePath();
    // a thin light halo under the black ink so the marks read against dark woods and ploughland
    g.lineJoin = 'round';
    g.lineWidth = 2;
    g.strokeStyle = HALO;
    g.stroke();
    g.fillStyle = INK;
    g.fill();
  };
  tri(cx, 4 * unit, 4 * unit);
  for (let k = 1; k <= 3; k++) {
    tri(cx - 4 * k * unit, 2 * unit, 2 * unit);
    tri(cx + 4 * k * unit, 2 * unit, 2 * unit);
  }

  // Range drum: one scale per round, engraved by elevation, turning under a fixed index at the top.
  const ref = v.gunElev ?? v.mgElev;
  const maxEl = Math.max(1e-4, ref(Math.max(spec.gunMaxM, spec.mgMaxM)));
  const degPerRad = 70 / maxEl; // the whole scale spans ~70 degrees of the ring
  const setEl = ref(v.autoRange ? Math.max(0, v.reticleRange) : v.setRange);
  const rows: { name: string; max: number; el: (r: number) => number; r: number }[] = [];
  if (v.gunElev && spec.gunMaxM > 0) rows.push({ name: v.ammoScale || 'Pzgr.', max: spec.gunMaxM, el: v.gunElev, r: R * 0.88 });
  rows.push({ name: 'M.G.', max: spec.mgMaxM, el: v.mgElev, r: R * (rows.length ? 0.78 : 0.86) });
  g.strokeStyle = INK;
  g.lineWidth = 1.3;
  for (const row of rows) {
    for (let r = 0; r <= row.max; r += 100) {
      const a = (-90 + (row.el(r) - setEl) * degPerRad) * (Math.PI / 180);
      if (Math.abs(a + Math.PI / 2) > 0.75) continue;
      const major = r % 200 === 0;
      const r0 = row.r, r1 = row.r - (major ? 9 : 5);
      // light halo under the black engraving, so the drum reads over dark roofs and woods as well as sky
      for (const pass of [0, 1]) {
        g.lineWidth = pass ? 1.3 : 3.2;
        g.strokeStyle = pass ? INK : HALO;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        g.stroke();
      }
      if (major) {
        g.save();
        g.translate(cx + Math.cos(a) * (r1 - 9), cy + Math.sin(a) * (r1 - 9));
        g.rotate(a + Math.PI / 2);
        haloText(g, `${r / 100}`, 0, 0, 'bold 12px "Courier New", Courier, monospace');
        g.restore();
      }
    }
    // Scale name to the left of the index.
    const a = (-90 - 40) * (Math.PI / 180);
    g.save();
    g.translate(cx + Math.cos(a) * (row.r - 6), cy + Math.sin(a) * (row.r - 6));
    g.rotate(a + Math.PI / 2);
    haloText(g, row.name, 0, 0, 'italic 12px Georgia, "Times New Roman", serif');
    g.restore();
  }
  // Fixed index: a small triangle pointing down onto the scales.
  const tip = cy - rows[0].r - 1;
  g.beginPath();
  g.moveTo(px(cx), tip);
  g.lineTo(cx - 6, tip - 10);
  g.lineTo(cx + 6, tip - 10);
  g.closePath();
  g.lineWidth = 2;
  g.strokeStyle = HALO;
  g.stroke();
  g.fillStyle = INK;
  g.fill();
}

/** Polish pattern (reconstruction): gapped crosshair, mil scale, range lines on the lower post. */
function polishGraticule(
  g: CanvasRenderingContext2D, cx: number, cy: number, R: number, pxPerRad: number, px: (x: number) => number, hair: number,
  spec: SightSpec, v: SightView,
): void {
  const tys = ((2 * Math.PI) / 6000) * pxPerRad;
  const gap = 3 * tys;
  // A soft light halo round every engraved line and figure (the drawing state is restored by the caller), so the
  // black graticule reads over dark woods and ploughland as well as over sky.
  g.shadowColor = 'rgba(232, 226, 200, 0.8)';
  g.shadowBlur = 2.5 / hair;
  const y0 = px(cy) + hair / 2, x0 = px(cx) + hair / 2;
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(cx - R, y0); g.lineTo(cx - gap, y0);
  g.moveTo(cx + gap, y0); g.lineTo(cx + R, y0);
  g.moveTo(x0, cy - R); g.lineTo(x0, cy - gap);
  g.stroke();
  // Thick outer stubs lead the eye in, as on most period telescopes.
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(cx - R, y0); g.lineTo(cx - R * 0.55, y0);
  g.moveTo(cx + R * 0.55, y0); g.lineTo(cx + R, y0);
  g.moveTo(x0, cy - R); g.lineTo(x0, cy - R * 0.6);
  g.moveTo(x0, cy + R); g.lineTo(x0, cy + R * 0.72);
  g.stroke();
  // Mil scale on the horizontal: a tick every 5 tysięcznych, numbered every 20.
  g.lineWidth = 1.2;
  g.font = 'bold 11px "Courier New", Courier, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  for (let m = 5; m * tys < R * 0.55; m += 5) {
    const h = m % 10 === 0 ? 6 : 3.5;
    for (const s of [-1, 1]) {
      const x = px(cx + s * m * tys) + hair / 2;
      g.beginPath();
      g.moveTo(x, y0 - h);
      g.lineTo(x, y0 + h);
      g.stroke();
      if (m % 20 === 0) g.fillText(`${m}`, x, y0 - 8);
    }
  }
  // Range scale: a graduated strip that slides past a fixed index as the range is set, one column per
  // weapon (ppanc. = armour-piercing, burz. = high explosive, ckm = machine gun), engraved by elevation.
  const cols: { name: string; max: number; el: (r: number) => number }[] = [];
  if (v.gunElev && spec.gunMaxM > 0) cols.push({ name: v.ammoScale === 'Sprgr.' ? 'burz.' : 'ppanc.', max: spec.gunMaxM, el: v.gunElev });
  cols.push({ name: 'ckm', max: spec.mgMaxM, el: v.mgElev });
  const ref = cols[0].el;
  // In the upper right quadrant, clear of the crosshair and the mil scale.
  const half = R * 0.3;
  const ym = cy - R * 0.45;
  const k = (1.6 * half) / Math.max(1e-4, ref(cols[0].max));
  const setEl = ref(v.autoRange ? Math.max(0, v.reticleRange) : v.setRange);
  const step = 46;
  const x0s = cx + R * 0.36;
  g.save();
  g.beginPath();
  g.rect(x0s - 14, ym - half, step * cols.length + 14, 2 * half);
  g.clip();
  g.lineWidth = 1.2;
  g.textBaseline = 'middle';
  cols.forEach((c, i) => {
    const x = px(x0s + i * step) + hair / 2;
    g.beginPath();
    g.moveTo(x, ym - half);
    g.lineTo(x, ym + half);
    g.stroke();
    for (let r = 0; r <= c.max; r += 100) {
      const y = px(ym - (c.el(r) - setEl) * k) + hair / 2;
      const major = r % 200 === 0;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (major ? 7 : 4), y);
      g.stroke();
      if (major) {
        g.textAlign = 'left';
        g.fillText(`${r / 100}`, x + 9, y);
      }
    }
  });
  g.restore();
  g.font = 'italic 12px Georgia, "Times New Roman", serif';
  g.textAlign = 'left';
  cols.forEach((c, i) => g.fillText(c.name, x0s + i * step - 4, ym - half - 10));
  // Fixed index pointing at the scales.
  g.beginPath();
  g.moveTo(x0s - 2, ym);
  g.lineTo(x0s - 11, ym - 5);
  g.lineTo(x0s - 11, ym + 5);
  g.closePath();
  g.fill();
  // Lower post from the centre gap.
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(x0, cy + gap);
  g.lineTo(x0, cy + R * 0.72);
  g.stroke();
}

/** Yards to metres. */
const YD = 0.9144;

/**
 * US M70F pattern: deflection line with 5-mil marks through the aiming point, range line hanging below it with a
 * cross line every 100 yards for the round loaded (numbered every 200, in hundreds). The range set on the sight
 * (or found by auto ranging) moves the gun; the lines then show where to hold for other ranges.
 */
export function usRangeMarks(el: (rangeM: number) => number, setRangeM: number, maxM: number, pxPerRad: number): { yd: number; dy: number }[] {
  const setEl = el(Math.max(0, setRangeM));
  const out: { yd: number; dy: number }[] = [];
  for (let yd = 0; yd * YD <= maxM; yd += 100) out.push({ yd, dy: (el(yd * YD) - setEl) * pxPerRad });
  return out;
}

function usGraticule(
  g: CanvasRenderingContext2D, cx: number, cy: number, R: number, pxPerRad: number, px: (x: number) => number, hair: number,
  spec: SightSpec, v: SightView,
): void {
  const mil = ((2 * Math.PI) / 6400) * pxPerRad;
  g.shadowColor = 'rgba(232, 226, 200, 0.8)';
  g.shadowBlur = 2.5 / hair;
  g.strokeStyle = INK;
  g.fillStyle = INK;
  const y0 = px(cy) + hair / 2, x0 = px(cx) + hair / 2;
  // deflection line with a mark every 5 mils, longer every 10, numbered every 20
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(cx - R, y0);
  g.lineTo(cx + R, y0);
  g.stroke();
  g.font = 'bold 11px "Courier New", Courier, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  for (let m = 5; m * mil < R * 0.9; m += 5) {
    const h = m % 10 === 0 ? 7 : 4;
    for (const s of [-1, 1]) {
      const x = px(cx + s * m * mil) + hair / 2;
      g.beginPath();
      g.moveTo(x, y0 - h);
      g.lineTo(x, y0 + h);
      g.stroke();
      if (m % 20 === 0) g.fillText(`${m}`, x, y0 - 9);
    }
  }
  // range line below the aiming point
  const el = v.gunElev && spec.gunMaxM > 0 ? v.gunElev : v.mgElev;
  const maxM = v.gunElev && spec.gunMaxM > 0 ? spec.gunMaxM : spec.mgMaxM;
  const set = v.autoRange ? Math.max(0, v.reticleRange) : v.setRange;
  const marks = usRangeMarks(el, set, maxM, pxPerRad);
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x0, cy + R);
  g.stroke();
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  // near the range set the lines crowd together: keep the lines at least 3 px apart and the numbers 12 px apart
  let lastLine = -Infinity, lastLabel = -Infinity;
  for (const { yd, dy } of marks) {
    if (yd === 0 || dy <= 3 || cy + dy > cy + R * 0.95) continue;
    if (dy - lastLine < 3) continue;
    lastLine = dy;
    // past 1,200 yards the lines close up: a line every 200, numbered every 400
    if (yd > 1200 && yd % 200 !== 0) continue;
    const major = yd > 1200 ? yd % 400 === 0 : yd % 200 === 0;
    const w = major ? 12 : 6;
    const y = px(cy + dy) + hair / 2;
    g.beginPath();
    g.moveTo(x0 - w, y);
    g.lineTo(x0 + w, y);
    g.stroke();
    if (major && dy - lastLabel >= 12) {
      g.fillText(`${yd / 100}`, x0 + w + 4, y);
      lastLabel = dy;
    }
  }
  // the round the lines are for, under the deflection line on the left
  g.font = 'italic 12px Georgia, "Times New Roman", serif';
  g.textAlign = 'right';
  g.fillText(v.ammoScale === 'Sprgr.' ? 'HE M48' : v.gunElev && spec.gunMaxM > 0 ? 'APC M61' : 'CAL .30', cx - 22, cy + 24);
}
