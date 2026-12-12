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
import { GRENADES, InfantryClass, kitOf, type GrenadeSpec } from './infantry';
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
  // Type 99 magnetic armour-piercing mine (1939): a khaki canvas-covered disc of about 1.25 kg with some 0.9 kg of
  // TNT/cyclonite and four magnets on its rim, the 5-6 s delay fuze struck to arm it. Placed or thrown onto a tank's
  // deck or side (it sticks); two together for thicker plate. The SNLF's answer to the amtracs and Shermans on Betio.
  {
    id: 'type99_mine', name: 'Type 99 magnetic mine', side: Faction.Germany, fuse: 5.5, explosiveKg: 0.9, fragmentation: false, massKg: 1.25, throwSpeed: 11,
    note: 'Japanese magnetic anti-tank charge: strike the fuze, then slap it on the engine deck or side of a tank or amtrac (it sticks) and get clear.',
    antiTank: { chargeKg: 0.9, blastKg: 1.6 },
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
  // 1944: the bazooka gunner and the Panzerfaust man keep hand grenades (the bundles were a 1939 expedient)
  const kit = kitOf(side);
  // Tarawa: the Japanese knee-mortar man carries one Type 99 magnetic mine; the Marine bazooka man hand grenades
  if (kit === 'JP') return { id: 'type99_mine', count: 1 };
  // the Boys gunner too (the Polish bundle is not British kit); the Afrikakorps man keeps the German bundle charge
  if (kit === 'US' || kit === 'DE44' || kit === 'USMC' || kit === 'UK') return null;
  // Red Army 1942: the PTRD (17 kg, a two-man weapon) leaves no room for a bundle; he keeps hand grenades
  if (kit === 'SU') return null;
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

/** Where a charge lies against the tank: which face, the gap to it, and whether it is on the deck, the turret roof or under the belly. */
function chargePlacement(t: TankSpec, local: { x: number; y: number; z: number }): { face: ChargeFace; standoff: number; onTop: boolean; onTurret: boolean; under: boolean } {
  const hw = t.width / 2, hl = t.length / 2;
  const hullTop = Math.max(0.95, t.height - t.turret[2]);
  const ox = Math.max(0, Math.abs(local.x) - hw);
  const oz = Math.max(0, Math.abs(local.z) - hl);
  const oyTop = Math.max(0, local.y - hullTop);
  const onTop = ox < 0.05 && oz < 0.05 && local.y >= hullTop - 0.25;
  const onTurret = Math.abs(local.x) < t.turret[0] / 2 && Math.abs(local.z + t.turretForward) < t.turret[1] / 2;
  const under = !onTop && ox < 0.05 && oz < 0.05 && local.y < 0.4;
  let standoff: number;
  if (onTop) standoff = Math.max(0, oyTop - (onTurret ? t.turret[2] : 0));
  else if (under) standoff = Math.max(0, 0.4 - local.y);
  else standoff = Math.hypot(ox, oz, Math.max(0, local.y - hullTop), Math.max(0, 0.55 - local.y));
  const face: ChargeFace = onTop ? 'top' : under ? 'belly' : ox >= oz ? 'side' : local.z > 0 ? 'rear' : 'front';
  return { face, standoff, onTop, onTurret, under };
}

export interface HandGrenadeResult {
  face: ChargeFace;
  standoff: number;
  /** Too far from the tank to do anything to it. */
  none: boolean;
  /** What it did, for the hit text: '' when it only scorched the paint. */
  effect: '' | 'Engine damaged' | 'Track damaged' | 'Vision block smashed' | 'Commander hit';
}

/**
 * An ordinary hand grenade (Stielhandgranate 24, wz. 24, wz. 33) bursting on or beside a tank, `local`
 * in the tank's frame as for applyChargeToTank. 60-170 g of explosive cannot break any tank plate: on
 * the engine deck it can wreck the louvres, radiator or carburettor and now and then light the fuel;
 * under or against a track it can crack a link or a road wheel; against the hull it scratches the paint
 * and cracks a vision block. The splinters of the iron wz. 33 cut down a commander standing in his hatch.
 * Far less than an anti-tank bundle.
 */
export function applyHandGrenadeToTank(t: TankSpec, d: TankDamage, explosiveKg: number, fragmentation: boolean,
  local: { x: number; y: number; z: number }, rng: Rand, commanderExposed = false): HandGrenadeResult {
  const p = chargePlacement(t, local);
  const res: HandGrenadeResult = { face: p.face, standoff: p.standoff, none: false, effect: '' };
  // the exposed commander's head is above the turret roof: splinters reach him from several metres
  const head = { x: 0, y: t.height + 0.45, z: t.turret[1] * 0.15 - t.turretForward };
  const headDist = Math.hypot(local.x - head.x, local.y - head.y, local.z - head.z);
  const reachHead = commanderExposed && headDist < (fragmentation ? 8 : 4);
  if (d.destroyed || (p.standoff > 1.5 && !reachHead)) {
    res.none = !reachHead;
    return res;
  }
  // 1 for the Stielhandgranate 24 (170 g); the wz. 33 (60 g) and wz. 24 (100 g) are a little weaker.
  const k = Math.cbrt(Math.max(0, explosiveKg) / 0.17);
  // blast against steel falls off fast with any gap
  const near = 1 / (1 + 4 * p.standoff);
  if (reachHead) {
    const i = t.crew.findIndex((r, n) => r === 'commander' && d.crew[n] > 0);
    const chance = (fragmentation ? 0.85 : 0.6) * Math.max(0, 1 - headDist / (fragmentation ? 8 : 4));
    if (i >= 0 && rng.next() < chance + 0.2) {
      d.crew[i] = Math.max(0, d.crew[i] - (0.5 + 0.6 * rng.next()) * (fragmentation ? 1.2 : 1));
      res.effect = 'Commander hit';
    }
  }
  if (p.standoff <= 1.5) {
    const rearHalf = local.z > 0;
    const engineDeck = (p.onTop && rearHalf && !p.onTurret) || (p.face === 'rear' && local.y > 0.6);
    if (engineDeck) {
      // engine-deck louvres, radiator, carburettor; a small chance of a fuel fire
      d.engine = Math.max(0, d.engine - (0.12 + 0.1 * rng.next()) * k * near);
      if (rng.next() < 0.3 * near) d.fuel = Math.max(0, d.fuel - 0.1 * k);
      if (rng.next() < 0.04 * k * near) d.onFire = true;
      d.structure = Math.max(0, d.structure - 0.025 * k * near);
      res.effect ||= 'Engine damaged';
    } else if (p.onTop) {
      // turret roof or the deck over the fighting compartment: shock, splinters at the vision blocks
      if (rng.next() < 0.4 * near) d.visionGunner = Math.max(0, d.visionGunner - 0.5);
      if (rng.next() < 0.25 * near) d.turretRing = Math.max(0, d.turretRing - 0.08 * k);
      for (let i = 0; i < d.crew.length; i++) if (d.crew[i] > 0 && rng.next() < 0.15 * near) d.crew[i] = Math.max(0, d.crew[i] - 0.06 * k);
      d.structure = Math.max(0, d.structure - 0.015 * k * near);
      if (!res.effect && d.visionGunner < 1) res.effect = 'Vision block smashed';
    } else {
      d.structure = Math.max(0, d.structure - 0.008 * k * near);
      if (p.face === 'front' && local.y > 0.6 && rng.next() < 0.3 * near) {
        d.visionDriver = Math.max(0, d.visionDriver - 0.5);
        res.effect ||= 'Vision block smashed';
      }
    }
    // low down against or under the running gear: a cracked link or road wheel (several grenades to break it)
    const hw = t.width / 2;
    if (!p.onTop && local.y < 0.9 && Math.abs(local.z) < t.length / 2 + 0.4) {
      const gap = Math.max(0, Math.abs(local.x) - (hw - 0.45));
      const hit = Math.max(0, 1 - gap / 0.8);
      if (hit > 0) {
        const key = local.x < 0 ? 'trackL' : 'trackR';
        d[key] = Math.max(0, d[key] - (0.1 + 0.12 * rng.next()) * k * hit);
        res.effect ||= 'Track damaged';
      }
    }
  }
  if (!d.destroyed) {
    if (d.structure <= 0) {
      d.destroyed = true;
      d.cause = 'blast';
    } else if (d.crew.every((c) => c <= 0)) {
      d.destroyed = true;
      d.cause = 'crew knocked out';
    }
  }
  return res;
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
