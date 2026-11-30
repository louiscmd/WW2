// Anti-tank grenade bundles of 1939 and what they do to a tank.
//
// Neither army had a purpose-made anti-tank hand grenade in September 1939. The Germans bound six
// Stielhandgranate 24 heads (handles unscrewed) round a complete stick grenade: the "geballte Ladung",
// about 3 kg with some 1.2 kg of TNT. The Poles wired several grenades round one whose fuse fired the
// lot (a "wiązka granatów"); here four wz. 33 bodies round a fifth. Both were heavy, could be thrown
// only 10-15 m, and had to go off on the tank or right against it: on the thin engine deck, against
// the rear plate, or under a track. A metre of air in between took most of the effect away, and the
// thrower was in danger if he had not got down behind cover.
import { Faction } from './ballistics';
import { GRENADES, InfantryClass, type GrenadeSpec } from './infantry';
import type { CrewRole, TankDamage, TankSpec } from './armor';

export interface AntiTankGrenadeSpec extends GrenadeSpec {
  antiTank: {
    /** TNT in the whole bundle (kg): sets what it does against armour in contact. */
    chargeKg: number;
    /**
     * Explosive mass passed to the general blast model for people nearby and the visual effect. Hand
     * grenades use a scaled figure (see grenade.ts); this one is set directly for the bundle.
     */
    blastKg: number;
  };
}

export const AT_GRENADES: readonly AntiTankGrenadeSpec[] = [
  {
    id: 'geballte_ladung', name: 'Geballte Ladung', side: Faction.Germany, fuse: 4.5, explosiveKg: 1.2, fragmentation: false, massKg: 3.0, throwSpeed: 10.5,
    note: 'Six Stielhandgranate 24 heads wired round a complete stick grenade, about 1.2 kg of TNT. Thrown 10-15 m onto the engine deck or under a track; take cover, the blast reaches the thrower.',
    antiTank: { chargeKg: 1.2, blastKg: 3.0 },
  },
  {
    id: 'wiazka_wz33', name: 'Wiązka granatów wz. 33', side: Faction.Poland, fuse: 3.5, explosiveKg: 0.3, fragmentation: true, massKg: 3.0, throwSpeed: 10,
    note: 'Four wz. 33 grenades wired round a fifth whose fuse fires the bundle. Thrown 10-15 m onto the engine deck or under a track; the iron bodies throw splinters far, so get down behind cover.',
    antiTank: { chargeKg: 0.3, blastKg: 4.0 },
  },
];

// Make the bundles known to findGrenade (inventory, crates, network) without changing the hand-grenade table.
for (const g of AT_GRENADES) if (!GRENADES.some((x) => x.id === g.id)) (GRENADES as GrenadeSpec[]).push(g);

export const isAntiTankGrenade = (spec: GrenadeSpec): spec is AntiTankGrenadeSpec => 'antiTank' in spec;
export const antiTankGrenadeFor = (side: Faction): AntiTankGrenadeSpec => AT_GRENADES.find((g) => g.side === side) ?? AT_GRENADES[0];

/** Bundles a soldier can carry (3 kg each). */
export const MAX_AT_GRENADES = 2;

/**
 * Issue at deployment, in place of the hand grenades: two bundles for the Polish anti-tank rifleman
 * (wz. 35, 9.5 kg), one for the German (the PzB 38 alone weighs 16 kg; one bundle already brings him to
 * the carrying limit).
 */
export function antiTankIssue(side: Faction, cls: InfantryClass): { id: string; count: number } | null {
  if (cls !== InfantryClass.AntiTank) return null;
  return { id: antiTankGrenadeFor(side).id, count: side === Faction.Germany ? 1 : 2 };
}

/**
 * Armour plate (mm) an unconfined charge breaks through: about 22 mm for 1 kg of TNT lying on the
 * plate, falling off fast with any gap between charge and plate.
 */
export function breachMm(chargeKg: number, standoffM: number): number {
  return (22 * Math.cbrt(Math.max(0, chargeKg))) / (1 + 3 * Math.max(0, standoffM));
}

export type ChargeFace = 'top' | 'belly' | 'side' | 'front' | 'rear';

export interface ChargeResult {
  face: ChargeFace;
  /** Gap between the charge and the hull (m). */
  standoff: number;
  /** Plate thickness at that face (mm) and what the charge breaks through. */
  armourMm: number;
  breachMm: number;
  breached: boolean;
  /** Track broken by this charge. */
  track: 'L' | 'R' | null;
  /** Too far from the tank to do anything to it. */
  none: boolean;
}

interface Rand {
  next(): number;
}

function hurtCrew(t: TankSpec, d: TankDamage, role: CrewRole, amount: number): void {
  const i = t.crew.findIndex((r, k) => r === role && d.crew[k] > 0);
  if (i >= 0) d.crew[i] = Math.max(0, d.crew[i] - amount);
}

/**
 * Effect of an anti-tank bundle going off at `local`, a point in the tank's own frame (metres; x to the
 * right, y up from the bottom of the tracks, -z forward). Changes `d`; the caller destroys the tank
 * when `d.destroyed` becomes true.
 */
export function applyChargeToTank(t: TankSpec, d: TankDamage, chargeKg: number, local: { x: number; y: number; z: number }, rng: Rand): ChargeResult {
  const hw = t.width / 2, hl = t.length / 2;
  const hullTop = Math.max(0.95, t.height - t.turret[2]);
  // Gap to the hull box (turret included in the height above the turret ring).
  const ox = Math.max(0, Math.abs(local.x) - hw);
  const oz = Math.max(0, Math.abs(local.z) - hl);
  const oyTop = Math.max(0, local.y - hullTop);
  const onTop = ox < 0.05 && oz < 0.05 && local.y >= hullTop - 0.25;
  // The turret sits turretForward ahead of the hull centre (forward is -z); a charge on its roof lies on it.
  const onTurret = Math.abs(local.x) < t.turret[0] / 2 && Math.abs(local.z + t.turretForward) < t.turret[1] / 2;
  // Under the hull: the belly plate is about 0.4 m above the ground. Beside it, the plate starts above the
  // running gear (about 0.55 m), which shields a charge lying in the grass.
  const under = !onTop && ox < 0.05 && oz < 0.05 && local.y < 0.4;
  let standoff: number;
  if (onTop) standoff = Math.max(0, oyTop - (onTurret ? t.turret[2] : 0));
  else if (under) standoff = Math.max(0, 0.4 - local.y);
  else standoff = Math.hypot(ox, oz, Math.max(0, local.y - hullTop), Math.max(0, 0.55 - local.y));
  let face: ChargeFace;
  if (onTop) face = 'top';
  else if (under) face = 'belly';
  else if (ox >= oz) face = 'side';
  else face = local.z > 0 ? 'rear' : 'front';
  const a = t.armor;
  // Belly plates were about as thin as the roof.
  const armourMm = face === 'top' || face === 'belly' ? a.top : face === 'side' ? a.hullSide : face === 'rear' ? a.hullRear : a.hullFront;
  const breach = breachMm(chargeKg, standoff);
  const res: ChargeResult = { face, standoff, armourMm, breachMm: breach, breached: false, track: null, none: standoff > 3 };
  if (res.none || d.destroyed) return res;
  const k = Math.cbrt(chargeKg);

  // Tracks: a charge on or beside the running gear, low down, breaks the track links or the road wheels.
  if (!onTop && local.y < 1.1 && Math.abs(local.z) < hl + 0.6) {
    // (under the hull the nearer track takes it)
    const gap = Math.max(0, Math.abs(local.x) - (hw - 0.45));
    const hit = Math.max(0, 1 - gap / (0.9 * k + 0.3));
    if (hit > 0) {
      const key = local.x < 0 ? 'trackL' : 'trackR';
      const before = d[key];
      if (rng.next() < 0.35 + 0.65 * hit) d[key] = Math.max(0, d[key] - (0.6 + 0.8 * hit) * k);
      if (before > 0 && d[key] <= 0) res.track = local.x < 0 ? 'L' : 'R';
    }
  }

  if (breach > armourMm) {
    res.breached = true;
    // Plate torn open: blast and spall into the compartment behind it.
    const sev = Math.min(2, 0.5 + (breach / armourMm - 1) * 1.2);
    const rearHalf = local.z > 0;
    const engineBay = face === 'rear' || (face !== 'front' && rearHalf && !(onTop && onTurret));
    if (engineBay) {
      d.engine = Math.max(0, d.engine - sev * (0.6 + 0.4 * rng.next()));
      d.transmission = Math.max(0, d.transmission - sev * 0.3 * rng.next());
      d.fuel = Math.max(0, d.fuel - sev * 0.5 * rng.next());
      if (rng.next() < 0.35 + 0.25 * sev) d.onFire = true;
      // blast through the bulkhead
      for (const role of t.crew) if (rng.next() < 0.3) hurtCrew(t, d, role, sev * 0.35);
    } else {
      // fighting compartment: crew, gun, turret ring, ammunition
      for (const role of t.crew) if (rng.next() < 0.75) hurtCrew(t, d, role, sev * (0.5 + 0.5 * rng.next()));
      if (rng.next() < 0.5) d.turretRing = Math.max(0, d.turretRing - sev * 0.5);
      if (rng.next() < 0.4) d.gun = Math.max(0, d.gun - sev * 0.4);
      if (rng.next() < 0.25 * sev) {
        d.ammoRack = 0;
        d.structure = 0;
        d.destroyed = true;
        d.cause = 'ammunition detonation';
        return res;
      }
    }
    d.structure = Math.max(0, d.structure - 0.35 * sev);
  } else if (standoff < 0.6) {
    // Not through, but the crew is shaken and bruised by the shock against the plate.
    for (const role of t.crew) if (rng.next() < 0.3) hurtCrew(t, d, role, 0.12 * k);
    d.structure = Math.max(0, d.structure - 0.06 * k);
  }
  if (!d.destroyed) {
    if (d.structure <= 0) {
      d.destroyed = true;
      d.cause = 'demolition charge';
    } else if (d.crew.every((c) => c <= 0)) {
      d.destroyed = true;
      d.cause = 'crew knocked out';
    }
  }
  return res;
}
