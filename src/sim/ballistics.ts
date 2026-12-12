// Munitions database and exterior ballistics.
// Every projectile (rifle bullet, aircraft cannon shell, tank shell, bomb) is one Munition record
// flown by the same integrator. Figures are approximate public-source values (see DEVELOPMENT_STATUS.md).
import { Vector3 } from 'three';
import { airDensity, clamp, clamp01, GRAVITY, lerp, speedOfSound, sq } from '../core/math';

export enum Faction {
  None = 0,
  Poland = 1,
  Germany = 2,
}

export const opponent = (f: Faction): Faction =>
  f === Faction.Poland ? Faction.Germany : f === Faction.Germany ? Faction.Poland : Faction.None;

export const factionName = (f: Faction): string =>
  f === Faction.Poland ? 'Poland' : f === Faction.Germany ? 'Germany' : 'Neutral';

/**
 * `heat`: a hollow (shaped) charge, the rocket of the bazooka or the Panzerfaust warhead. Its penetration does not
 * depend on the striking velocity (the jet of the charge does the work) and it bursts on whatever it strikes.
 */
export type MunitionKind = 'bullet' | 'apBullet' | 'cannonHE' | 'shellAP' | 'shellAPHE' | 'shellHE' | 'bomb' | 'heat';

export interface Munition {
  id: string;
  name: string;
  kind: MunitionKind;
  massKg: number;
  diameterMm: number;
  /** Drag relative to the G7-like reference curve. */
  formFactor: number;
  /** Reference velocity the penetration figure is quoted at. */
  muzzleVelocity: number;
  /** mm of rolled homogeneous armour at muzzleVelocity, 0 degrees. */
  penetrationMm: number;
  /** Damage to an unarmoured torso at muzzleVelocity. */
  baseDamage: number;
  /** TNT-equivalent filler. */
  explosiveKg: number;
  ricochetAngleDeg: number;
  normalizationDeg: number;
}

const M = (
  id: string, name: string, kind: MunitionKind, massKg: number, diameterMm: number, formFactor: number,
  muzzleVelocity: number, penetrationMm: number, baseDamage: number, explosiveKg: number,
  ricochetAngleDeg: number, normalizationDeg: number,
): Munition => ({ id, name, kind, massKg, diameterMm, formFactor, muzzleVelocity, penetrationMm, baseDamage, explosiveKg, ricochetAngleDeg, normalizationDeg });

export const MUNITIONS: readonly Munition[] = [
  // Small arms
  M('792_s_pl', '7.92x57 S (Polish)', 'bullet', 0.0100, 8.2, 1.24, 845, 8, 110, 0, 75, 0),
  M('792_ss', '7.92x57 s.S.', 'bullet', 0.0128, 8.2, 0.97, 760, 8.5, 110, 0, 75, 0),
  M('792_smk', '7.92x57 S.m.K. (AP)', 'apBullet', 0.0115, 8.2, 1.0, 785, 13, 100, 0, 72, 0),
  M('9x19', '9x19 Parabellum', 'bullet', 0.0080, 9.0, 1.9, 360, 2, 45, 0, 78, 0),
  M('792_ds', '7.92x107 DS (AT rifle)', 'apBullet', 0.0128, 8.2, 0.95, 1275, 36, 140, 0, 65, 2),
  M('792_p318', '7.92x94 Patrone 318', 'apBullet', 0.0146, 8.2, 0.95, 1210, 32, 140, 0, 65, 2),
  // 1944. Cartridge, Ball, Caliber .30, M2 (152 gr flat-base bullet, 2,805 ft/s from the M1 rifle's 24-inch barrel)
  // and the black-tipped AP M2 (168 gr, tungsten-chrome steel core, 2,775 ft/s; about 12 mm of plate at 100 m).
  M('3006_m2', '.30-06 Ball M2', 'bullet', 0.00985, 7.8, 1.12, 853, 8, 110, 0, 75, 0),
  M('3006_ap', '.30-06 AP M2', 'apBullet', 0.0109, 7.8, 1.0, 845, 12, 100, 0, 72, 0),
  // Cartridge, Ball, Caliber .45, M1911: 230 gr round-nose at about 830 ft/s (pistol) to 920 ft/s (Thompson).
  M('45acp', '.45 ACP Ball M1911', 'bullet', 0.0149, 11.5, 2.2, 265, 2, 55, 0, 78, 0),
  // 7.92 x 33 mm Kurz (Pistolenpatrone 43 m.E.): 8.1 g bullet at about 685 m/s, the StG 44 cartridge.
  M('792_kurz', '7.92x33 Kurz', 'bullet', 0.0081, 7.9, 1.1, 685, 6, 95, 0, 75, 0),
  // Soviet Union, 1942. 7.62 x 54R: the L light ball (9.6 g, 865 m/s from the Mosin 91/30) and the B-30 armour-piercing
  // (11.0 g, steel core, about 10 mm at 100 m). 7.62 x 25 Tokarev P: 5.5 g at about 490 m/s from the PPSh-41's 269 mm
  // barrel (420 from the TT pistol). 14.5 x 114 B-32 for the PTRD: 64 g armour-piercing incendiary at 1,012 m/s,
  // about 35-40 mm of plate at 100 m.
  M('762x54r', '7.62x54R L (light ball)', 'bullet', 0.0096, 7.92, 1.15, 865, 8, 110, 0, 75, 0),
  M('762x54r_b30', '7.62x54R B-30 (AP)', 'apBullet', 0.0110, 7.92, 1.0, 840, 11, 100, 0, 72, 0),
  M('762x25', '7.62x25 Tokarev P', 'bullet', 0.0055, 7.85, 1.7, 490, 3, 45, 0, 78, 0),
  M('145x114', '14.5x114 B-32 (AP-I)', 'apBullet', 0.064, 14.9, 0.9, 1012, 38, 200, 0, 65, 2),
  // 1942, British (El Alamein). .303 British Ball Mk VII: 174 gr (11.3 g) spitzer with its aluminium-tipped nose, about
  // 2,440 ft/s (744 m/s) from the SMLE; the Bren fires the same round. The AP W Mk I Z: steel core, about 12 mm of
  // plate at 100 m. .55 Boys W Mk I: 47.6 g steel-cored bullet at 2,900 ft/s (884 m/s), about 23 mm at 100 m. Cartridge,
  // Pistol, .38 Mk I (the ".38/200"): 200 gr (13 g) lead bullet at about 620 ft/s (190 m/s) from the Enfield No. 2.
  M('303_mk7', '.303 Ball Mk VII', 'bullet', 0.0113, 7.9, 1.05, 744, 8, 110, 0, 75, 0),
  M('303_ap', '.303 AP W Mk I Z', 'apBullet', 0.0112, 7.9, 1.0, 760, 12, 100, 0, 72, 0),
  M('55_boys', '.55 Boys W Mk I (AP)', 'apBullet', 0.0476, 14.3, 0.95, 884, 23, 160, 0, 65, 2),
  M('38_200', '.38/200 Mk I (revolver)', 'bullet', 0.013, 9.1, 2.4, 190, 1.5, 48, 0, 78, 0),
  // Rockets and recoilless charges (hollow charge, penetration independent of velocity). M6A1: 1.59 kg, 60 mm, about
  // 0.23 kg of pentolite, 83 m/s (270 ft/s), 80-100 mm of plate. Panzerfaust 30: the 149 mm warhead with 0.8 kg of
  // TNT/RDX, about 2.9 kg in flight, 30 m/s; about 200 mm of plate (the 140 mm often quoted is the smaller-headed
  // Panzerfaust 30 klein / Faustpatrone). Drag factors are estimates.
  M('m6a1', '2.36 in rocket M6A1 (HEAT)', 'heat', 1.59, 60, 2.6, 83, 90, 300, 0.23, 80, 0),
  M('pzf30', 'Panzerfaust 30 hollow charge', 'heat', 2.9, 149, 1.5, 30, 200, 400, 0.8, 80, 0),
  // Tarawa 1943. 6.5 x 50 mm SR Arisaka (Type 38 ball, 9 g spitzer at about 762 m/s from the Type 38 rifle) and
  // 7.7 x 58 mm Arisaka (Type 99 ball, 11.8 g at about 730 m/s from the Type 99 rifle); 8 x 22 mm Nambu (6.6 g at
  // about 290 m/s); .30 Carbine M1 (7.1 g at 600 m/s, 1,990 ft/s, from the 18 in barrel of the M1 carbine).
  M('65_arisaka', '6.5x50 Arisaka Type 38', 'bullet', 0.0090, 6.7, 1.15, 762, 7, 95, 0, 76, 0),
  M('77_arisaka', '7.7x58 Arisaka Type 99', 'bullet', 0.0118, 7.9, 1.0, 730, 8.5, 112, 0, 75, 0),
  M('8_nambu', '8x22 Nambu', 'bullet', 0.0066, 8.1, 2.0, 290, 1.5, 40, 0, 78, 0),
  M('30_carbine', '.30 Carbine Ball M1', 'bullet', 0.0071, 7.8, 1.8, 600, 4, 70, 0, 77, 0),
  // 50 mm Type 89 HE shell of the "knee mortar" (Type 89 grenade discharger): 0.79 kg with about 0.15 kg of TNT;
  // 670 m at 45 degrees means some 85 m/s at the muzzle.
  M('50_type89_he', '50 mm Type 89 HE shell', 'shellHE', 0.79, 50, 2.0, 85, 3, 220, 0.15, 80, 0),
  // Aircraft cannon
  M('20_mgff_he', '20 mm MG FF HE', 'cannonHE', 0.092, 20, 1.6, 600, 6, 160, 0.0186, 70, 0),
  // Tank guns
  M('20_kwk30_ap', '20 mm Pzgr. (KwK 30)', 'shellAP', 0.148, 20, 1.3, 780, 27, 160, 0, 68, 3),
  M('20_kwk30_he', '20 mm Sprgr. (KwK 30)', 'shellHE', 0.115, 20, 1.4, 900, 4, 120, 0.006, 70, 0),
  M('37_bofors_ap', '37 mm Bofors wz. 37 AP', 'shellAP', 0.70, 37, 1.25, 800, 48, 250, 0, 68, 4),
  M('37_bofors_he', '37 mm Bofors wz. 37 HE', 'shellHE', 0.65, 37, 1.3, 790, 6, 200, 0.025, 72, 0),
  M('37_kwk36_aphe', '37 mm Pzgr. (KwK 36)', 'shellAPHE', 0.685, 37, 1.25, 745, 43, 260, 0.013, 68, 4),
  M('37_kwk36_he', '37 mm Sprgr. (KwK 36)', 'shellHE', 0.615, 37, 1.3, 745, 6, 200, 0.025, 72, 0),
  M('47_vickers_ap', '47 mm Vickers 3-pdr AP', 'shellAP', 1.5, 47, 1.5, 450, 32, 300, 0, 66, 5),
  M('47_vickers_he', '47 mm Vickers 3-pdr HE', 'shellHE', 1.4, 47, 1.5, 450, 8, 260, 0.06, 72, 0),
  // 7.5 cm KwK 37 L/24 (Pz.Kpfw. IV): Sprgr. 34 (5.74 kg, 0.66 kg amatol/TNT, 420 m/s) and the K.Gr.rot Pz.
  // capped AP shell (6.8 kg, small bursting charge, 385 m/s, about 41 mm at 100 m)
  M('75_kwk37_he', '7.5 cm Sprgr. 34 (KwK 37)', 'shellHE', 5.74, 75, 1.35, 420, 10, 400, 0.66, 74, 0),
  M('75_kwk37_ap', '7.5 cm K.Gr.rot Pz. (KwK 37)', 'shellAPHE', 6.8, 75, 1.3, 385, 41, 420, 0.08, 66, 6),
  // 75 mm Gun M3 (M4 Sherman): M61 APC (armour-piercing capped with a ballistic cap and a small Explosive D filler,
  // 6.79 kg, 619 m/s, about 88 mm at 100 m at normal impact) and M48 HE (6.3 kg, 0.67 kg TNT, 464 m/s with the reduced
  // charge the tank guns fired)
  M('75_m3_m61', '75 mm APC M61', 'shellAPHE', 6.79, 75, 1.15, 619, 88, 450, 0.064, 68, 5),
  M('75_m3_m48', '75 mm HE M48', 'shellHE', 6.3, 75, 1.35, 464, 12, 420, 0.67, 74, 0),
  // Anti-aircraft guns: high-explosive tracer shells with a nose percussion fuze and a self-destroying element
  M('40_bofors_he', '40 mm Bofors wz. 36 HE-T', 'shellHE', 0.9, 40, 1.15, 850, 8, 260, 0.06, 72, 0),
  M('20_flak_he', '2 cm Sprgr. L/Spur (Flak 30)', 'shellHE', 0.115, 20, 1.4, 900, 4, 120, 0.006, 70, 0),
  // Bombs (muzzle velocity = nominal release speed)
  M('bomb_sc50', 'SC 50 (50 kg)', 'bomb', 50, 200, 2.5, 100, 30, 400, 25, 85, 0),
  M('bomb_sc250', 'SC 250 (250 kg)', 'bomb', 250, 368, 2.5, 100, 60, 600, 130, 85, 0),
  M('bomb_pl100', '100 kg Polish GB', 'bomb', 100, 250, 2.5, 100, 40, 500, 50, 85, 0),
];

export function findMunition(id: string): Munition {
  const m = MUNITIONS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown munition ${id}`);
  return m;
}

export const isExplosive = (m: Munition): boolean => m.explosiveKg > 0;
export const isArmorPiercing = (m: Munition): boolean => m.kind === 'shellAP' || m.kind === 'shellAPHE' || m.kind === 'apBullet' || m.kind === 'heat';

const CD_MACH = [0.0, 0.7, 0.85, 0.95, 1.0, 1.05, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0];
const CD_VAL = [0.12, 0.12, 0.128, 0.2, 0.38, 0.401, 0.385, 0.351, 0.298, 0.265, 0.24, 0.215];

/** Drag coefficient of the reference (G7-like) projectile versus Mach number. */
export function referenceDragCd(mach: number): number {
  if (mach <= CD_MACH[0]) return CD_VAL[0];
  for (let i = 1; i < CD_MACH.length; i++) {
    if (mach <= CD_MACH[i]) {
      const t = (mach - CD_MACH[i - 1]) / (CD_MACH[i] - CD_MACH[i - 1]);
      return lerp(CD_VAL[i - 1], CD_VAL[i], t);
    }
  }
  return CD_VAL[CD_VAL.length - 1];
}

/** Drag deceleration magnitude (m/s^2) for a speed v at an altitude. */
export function dragDecel(m: Munition, v: number, altitude: number): number {
  const d = m.diameterMm * 0.001;
  const area = Math.PI * 0.25 * d * d;
  const cd = referenceDragCd(v / speedOfSound(altitude)) * m.formFactor;
  return (0.5 * airDensity(altitude) * v * v * cd * area) / m.massKg;
}

export interface ProjectileState {
  pos: Vector3;
  vel: Vector3;
  time: number;
  distance: number;
}

const tmpV = new Vector3();

/** One midpoint (RK2) integration step: gravity and drag. Mutates p. */
export function stepProjectile(p: ProjectileState, m: Munition, dt: number): void {
  const v1 = p.vel.length();
  const a1 = v1 > 1e-6 ? dragDecel(m, v1, p.pos.y) / v1 : 0;
  // velocity at midpoint
  const vmx = p.vel.x - p.vel.x * a1 * dt * 0.5;
  const vmy = p.vel.y + (-p.vel.y * a1 - GRAVITY) * dt * 0.5;
  const vmz = p.vel.z - p.vel.z * a1 * dt * 0.5;
  const vm = Math.sqrt(vmx * vmx + vmy * vmy + vmz * vmz);
  const a2 = vm > 1e-6 ? dragDecel(m, vm, p.pos.y + vmy * dt * 0.5) / vm : 0;
  tmpV.set(vmx * dt, vmy * dt, vmz * dt);
  p.pos.add(tmpV);
  p.vel.x -= vmx * a2 * dt;
  p.vel.y += (-vmy * a2 - GRAVITY) * dt;
  p.vel.z -= vmz * a2 * dt;
  p.time += dt;
  p.distance += tmpV.length();
}

/** Flies a projectile north (-Z) until it is rangeM downrange. */
export function simulateToRange(m: Munition, muzzleVelocity: number, elevationRad: number, rangeM: number, dt = 0.0005): ProjectileState {
  const p: ProjectileState = {
    pos: new Vector3(),
    vel: new Vector3(0, Math.sin(elevationRad), -Math.cos(elevationRad)).multiplyScalar(muzzleVelocity),
    time: 0,
    distance: 0,
  };
  let guard = 0;
  // A round that can not carry to the range (a slow rocket aimed low at a long range) falls forever while drag eats
  // its forward speed: stop once it is far below the line or has almost no way on (it is short; that is all a
  // caller needs). Without this the loop ran its full two million steps, thirty times per sight setting: a
  // multi-second freeze whenever a Panzerfaust man laid his sight on a target out of reach.
  const floor = -Math.max(200, rangeM * 2);
  while (-p.pos.z < rangeM && guard < 2_000_000) {
    stepProjectile(p, m, dt);
    guard++;
    if (p.pos.y < floor || (p.vel.z > -0.5 && p.pos.y < 0)) break;
  }
  return p;
}

/**
 * Elevation (radians) at which the trajectory crosses the line of sight at rangeM. `maxRad`: the highest
 * elevation searched (slow rockets and the Panzerfaust need up to some 25 degrees).
 */
export function zeroElevation(m: Munition, muzzleVelocity: number, rangeM: number, maxRad = 0.2): number {
  let lo = -0.05, hi = maxRad;
  for (let i = 0; i < 30; i++) {
    const mid = 0.5 * (lo + hi);
    const p = simulateToRange(m, muzzleVelocity, mid, rangeM, 0.001);
    if (p.pos.y > 0) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

/** De Marre scaling of penetration with impact velocity. */
export function penetrationAt(m: Munition, impactVelocity: number): number {
  if (m.kind === 'heat') return m.penetrationMm; // the jet, not the striking velocity, goes through
  if (impactVelocity <= 0) return 0;
  return m.penetrationMm * Math.pow(impactVelocity / m.muzzleVelocity, 1.43);
}

/** Damage to flesh; never below 45 % of base so a rifle hit stays serious at range. */
export function impactDamage(m: Munition, impactVelocity: number): number {
  const ratio = sq(clamp(impactVelocity / m.muzzleVelocity, 0, 1.2));
  return m.baseDamage * (0.45 + 0.55 * clamp01(ratio));
}

// ---------------------------------------------------------------------------------------------
// Penetration of battlefield materials
// ---------------------------------------------------------------------------------------------
export type SurfaceMaterial = 'earth' | 'sand' | 'sandbag' | 'wood' | 'brick' | 'concrete' | 'steel' | 'glass' | 'water' | 'flesh' | 'foliage';

/** mm of RHA equivalent per centimetre of material. */
export const MATERIAL_RESISTANCE: Record<SurfaceMaterial, number> = {
  earth: 0.3, sand: 0.35, sandbag: 0.3, wood: 0.12, brick: 0.7, concrete: 1.1, steel: 10, glass: 0.2, water: 0.25, flesh: 0.06, foliage: 0.004,
};

export interface MaterialPenetration {
  penetrated: boolean;
  residualVelocity: number;
}

export function penetrateMaterial(m: Munition, impactVelocity: number, mat: SurfaceMaterial, thicknessCm: number): MaterialPenetration {
  if (m.kind === 'bomb') return { penetrated: false, residualVelocity: 0 };
  const capability = penetrationAt(m, impactVelocity);
  const required = thicknessCm * MATERIAL_RESISTANCE[mat];
  if (capability <= required || capability <= 0) return { penetrated: false, residualVelocity: 0 };
  const fraction = 1 - required / capability;
  return { penetrated: true, residualVelocity: impactVelocity * Math.pow(clamp01(fraction), 1 / 1.43) };
}

/** Lethal radius in metres for an explosive charge. */
export const blastRadius = (explosiveKg: number): number => (explosiveKg <= 0 ? 0 : 4.5 * Math.cbrt(explosiveKg) + 1);

/** Splash damage at a distance from the blast centre (quadratic fall-off). */
export function blastDamage(explosiveKg: number, distance: number): number {
  const r = blastRadius(explosiveKg) * 1.6;
  if (distance >= r) return 0;
  const peak = 150 + 60 * Math.cbrt(explosiveKg);
  return peak * sq(1 - distance / r);
}
