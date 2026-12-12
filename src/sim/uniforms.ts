// Soldier appearance options by nation (customisation and AI variety). Data only.
import { Faction } from './ballistics';
import { soldierVariant, type SoldierVariant } from './nations';

export interface UniformOption {
  name: string;
  note: string;
  color: number;
  /** Long greatcoat over the tunic. */
  coat?: boolean;
}

/**
 * helmetUS: the US M1 (1944, and the Marines' of 1943); helmetDE44: the German M42 (1944); helmetJP: the Japanese Type
 * 90; helmetUK: the British Mk II (Brodie); helmetDAK: the M35 painted sand (Afrikakorps); pithDAK: the tropical sun
 * helmet; capDAK: the tropical side cap (1942).
 */
export type HeadgearKind = 'helmetPL' | 'helmetDE' | 'capPL' | 'capDE' | 'helmetUS' | 'helmetDE44' | 'helmetSU' | 'capSU' | 'helmetJP' | 'helmetUK' | 'helmetDAK' | 'pithDAK' | 'capDAK';

export interface HeadgearOption {
  name: string;
  note: string;
  kind: HeadgearKind;
  /** Foliage tucked into a band or net for camouflage (the 1944 helmets: a camouflage net). */
  foliage?: boolean;
  /** The US Marine Corps camouflage cloth cover over the M1 (instead of a net). */
  cover?: boolean;
}

export interface FaceOption {
  name: string;
  skin: number;
  moustache?: boolean;
}

export const UNIFORMS: Record<number, UniformOption[]> = {
  [Faction.Poland]: [
    { name: 'Mundur wz. 36', note: 'Khaki field uniform of the 1936 pattern.', color: 0x6b6a45 },
    { name: 'Faded wz. 36', note: 'The same uniform, sun-bleached after weeks of marching in a hot September.', color: 0x7f7c58 },
    { name: 'Płaszcz wz. 36', note: 'Long khaki greatcoat, worn on cold nights and in the rain.', color: 0x5f5d40, coat: true },
  ],
  [Faction.Germany]: [
    { name: 'Feldbluse M36', note: 'Field-grey tunic of the 1936 pattern.', color: 0x5f6556 },
    { name: 'Faded M36', note: 'Field grey washed out by sun and rain.', color: 0x717566 },
    { name: 'Mantel M36', note: 'Field-grey greatcoat with dark green collar.', color: 0x55584f, coat: true },
  ],
};

export const HEADGEAR: Record<number, HeadgearOption[]> = {
  [Faction.Poland]: [
    { name: 'Hełm wz. 31', note: 'Polish steel helmet, the type issued to most infantry in 1939.', kind: 'helmetPL' },
    { name: 'Hełm wz. 31 with foliage', note: 'Leaves and grass tucked into a band for camouflage.', kind: 'helmetPL', foliage: true },
    { name: 'Rogatywka wz. 37', note: 'Square-topped Polish field cap.', kind: 'capPL' },
  ],
  [Faction.Germany]: [
    { name: 'Stahlhelm M35', note: 'German steel helmet of the 1935 pattern.', kind: 'helmetDE' },
    { name: 'M35 with foliage band', note: 'Foliage held by a rubber band or bread-bag strap.', kind: 'helmetDE', foliage: true },
    { name: 'Feldmütze M34', note: 'Field-grey side cap.', kind: 'capDE' },
  ],
};

/** United States, 6 June 1944: the US soldier model (M1941 field jacket, M1 helmet). */
const US_UNIFORMS: UniformOption[] = [
  { name: 'M1941 field jacket', note: 'Olive drab field jacket over wool shirt and trousers, Normandy 1944.', color: 0x6b6247 },
  { name: 'Assault jacket', note: 'The jacket and wool uniform impregnated against gas for the assault waves: stiff, darker and greener.', color: 0x5c5c43 },
  { name: 'Faded M1941', note: 'The same jacket, washed out by salt water and weeks in the field.', color: 0x7c7458 },
];
const US_HEADGEAR: HeadgearOption[] = [
  { name: 'M1 helmet', note: 'American steel helmet with its liner, the chin strap hanging loose.', kind: 'helmetUS' },
  { name: 'M1 helmet with net', note: 'Camouflage net over the M1, as many wore it in Normandy.', kind: 'helmetUS', foliage: true },
];
/** Germany, 1944 (Normandy, 352nd and 716th Infantry Divisions): M43 blouse, M42 helmet. */
const DE44_UNIFORMS: UniformOption[] = [
  { name: 'Feldbluse M43', note: 'Field-grey blouse of the 1943 pattern: plain pockets, straight flaps, field-grey collar.', color: 0x5d5f52 },
  { name: 'Faded M43', note: 'Wartime wool washed out to a grey-green.', color: 0x6e6f62 },
  { name: 'Late-war M43', note: 'Coarse late-war cloth of a browner field grey.', color: 0x5f5b4c },
];
const DE44_HEADGEAR: HeadgearOption[] = [
  { name: 'Stahlhelm M42', note: 'The 1942 pattern helmet with its raw edge, no decals.', kind: 'helmetDE44' },
  { name: 'M42 with net', note: 'Camouflage net for foliage, common in Normandy.', kind: 'helmetDE44', foliage: true },
];

/**
 * Red Army, autumn 1942 (Stalingrad): the soldier_su model. The gymnastyorka's khaki ran from a greenish olive to a
 * sandy khaki between makers, and washed out quickly to a pale straw colour.
 */
const SU_UNIFORMS: UniformOption[] = [
  { name: 'Gymnastyorka M35', note: 'Khaki cotton field shirt, worn outside the breeches and belted, raspberry infantry collar tabs. No shoulder boards until 1943.', color: 0x7a7350 },
  { name: 'Faded gymnastyorka', note: 'The same shirt washed out by sun and sweat to a pale straw khaki, as most were by the autumn.', color: 0x958b68 },
  { name: 'Wartime khaki', note: 'A darker, greener wartime cloth from the 1942 factories.', color: 0x676446 },
];
const SU_HEADGEAR: HeadgearOption[] = [
  { name: 'SSh-40 helmet', note: 'Soviet steel helmet of 1940: a round dome with a short flared skirt, painted green.', kind: 'helmetSU' },
  { name: 'Pilotka', note: 'Khaki side cap with the red enamel star, the everyday headgear of the Red Army soldier.', kind: 'capSU' },
];

/**
 * Japan, Betio (Tarawa) November 1943: the Special Naval Landing Force in the Navy's green Type 3 landing uniform,
 * the Type 90 helmet with the anchor badge of the naval landing forces.
 */
const JP_UNIFORMS: UniformOption[] = [
  { name: 'Type 3 landing uniform', note: 'The Navy\'s green wool-cotton land combat uniform of the Special Naval Landing Force, worn with puttees.', color: 0x5c5e3c },
  { name: 'Faded green', note: 'The same uniform bleached by the equatorial sun and coral dust.', color: 0x6e6f4d },
  { name: 'Tropical khaki-green', note: 'A lighter, browner cotton issue of the tropical stations.', color: 0x6c6443 },
];
const JP_HEADGEAR: HeadgearOption[] = [
  { name: 'Type 90 helmet', note: 'Japanese steel helmet with the naval landing forces\' brass anchor badge, tied on with cloth tapes.', kind: 'helmetJP' },
  { name: 'Type 90 with net', note: 'A string net over the helmet to hold palm fronds and grass.', kind: 'helmetJP', foliage: true },
];
/** US Marine Corps, Tarawa November 1943: sage-green herringbone twill utilities, the M1 with the new camouflage cover. */
const USMC_UNIFORMS: UniformOption[] = [
  { name: 'P41 utilities', note: 'Sage-green herringbone twill (HBT) jacket and trousers, the eagle, globe and anchor stencilled on the pocket.', color: 0x6f7357 },
  { name: 'Faded utilities', note: 'HBT washed out to a pale grey-green by sun and salt.', color: 0x838669 },
  { name: 'Soaked utilities', note: 'Dark with sea water after the wade from the reef.', color: 0x585c44 },
];
const USMC_HEADGEAR: HeadgearOption[] = [
  { name: 'M1 with camouflage cover', note: 'The Marine Corps\' reversible leaf-pattern helmet cover, first worn in numbers on Tarawa.', kind: 'helmetUS', cover: true },
  { name: 'M1 helmet', note: 'The bare M1, its web chin straps hanging loose.', kind: 'helmetUS' },
  { name: 'M1 with net', note: 'A camouflage net over the M1.', kind: 'helmetUS', foliage: true },
];

/**
 * British Eighth Army, El Alamein, the night of 23 October 1942: desert nights were cold and most infantry went in
 * wearing battledress serge (or the khaki drill jacket with a pullover), with 37 pattern webbing scrubbed pale and
 * the Mk II steel helmet, often under a net or hessian scrim.
 */
const UK_UNIFORMS: UniformOption[] = [
  { name: 'Battledress, serge', note: 'The 1937 pattern battledress blouse and trousers in khaki serge, worn for the cold desert nights of October.', color: 0x6a5a3c },
  { name: 'Khaki drill', note: 'The cotton khaki drill of the Middle East, bleached pale by months of desert sun.', color: 0xa38d64 },
  { name: 'Faded battledress', note: 'Serge washed out by sun, sand and sweat to a sandy brown.', color: 0x7f6d4c },
];
const UK_HEADGEAR: HeadgearOption[] = [
  { name: 'Helmet Mk II', note: 'The British steel helmet: a shallow bowl with a wide brim, the chin strap under the chin.', kind: 'helmetUK' },
  { name: 'Mk II with net', note: 'A camouflage net over the helmet, with strips of hessian scrim against the glare.', kind: 'helmetUK', foliage: true },
];
/**
 * Deutsches Afrikakorps, 1942: the olive cotton tropical tunic with its open collar, long trousers in the lace-up
 * canvas and leather tropical boots; the M35 helmet painted sand, the cork sun helmet (pith helmet) or the tropical
 * side cap. Colours fade fast in the desert from olive to a pale sand.
 */
const DAK_UNIFORMS: UniformOption[] = [
  { name: 'Tropenrock', note: 'The tropical tunic in olive cotton drill, open collar, pleated pockets.', color: 0x6f6745 },
  { name: 'Faded Tropenrock', note: 'Bleached by the sun to a pale sand: the look of a desert veteran.', color: 0x9c9068 },
  { name: 'Tropenrock, khaki', note: 'A browner cotton of a later delivery.', color: 0x7d6a48 },
];
const DAK_HEADGEAR: HeadgearOption[] = [
  { name: 'Stahlhelm M35, sand', note: 'The M35 painted sand-yellow over its field grey, the eagle decal still on the side.', kind: 'helmetDAK' },
  { name: 'M35 with net', note: 'A net over the sand helmet for scrub and camel-thorn.', kind: 'helmetDAK', foliage: true },
  { name: 'Tropenhelm', note: 'The cork sun helmet with its olive cloth cover and the two metal shields: worn early, rare at the front by 1942.', kind: 'pithDAK' },
  { name: 'Feldmütze, tropical', note: 'The olive tropical side cap with the eagle and the cockade.', kind: 'capDAK' },
];

const VARIANT_UNIFORMS: Record<SoldierVariant, UniformOption[]> = {
  pl: UNIFORMS[Faction.Poland], de: UNIFORMS[Faction.Germany], us: US_UNIFORMS, de44: DE44_UNIFORMS, su: SU_UNIFORMS, jp: JP_UNIFORMS, usmc: USMC_UNIFORMS,
  uk: UK_UNIFORMS, dak: DAK_UNIFORMS,
};
const VARIANT_HEADGEAR: Record<SoldierVariant, HeadgearOption[]> = {
  pl: HEADGEAR[Faction.Poland], de: HEADGEAR[Faction.Germany], us: US_HEADGEAR, de44: DE44_HEADGEAR, su: SU_HEADGEAR, jp: JP_HEADGEAR, usmc: USMC_HEADGEAR,
  uk: UK_HEADGEAR, dak: DAK_HEADGEAR,
};

/** Uniforms of a team in the active battle, by its soldier variant (Germany's 1939 or 1944 look by the battle). */
export const uniformsFor = (f: Faction): UniformOption[] => VARIANT_UNIFORMS[soldierVariant(f)] ?? UNIFORMS[Faction.Poland];
export const headgearFor = (f: Faction): HeadgearOption[] => VARIANT_HEADGEAR[soldierVariant(f)] ?? HEADGEAR[Faction.Poland];

export const FACES: FaceOption[] = [
  { name: 'Fair', skin: 0xe0b08a },
  { name: 'Weathered', skin: 0xc8946c, moustache: true },
  { name: 'Ruddy', skin: 0xd99f80 },
  { name: 'Olive', skin: 0xbf8f68 },
];

export const pickIndex = <T>(list: T[], i: number): T => list[Math.max(0, Math.min(list.length - 1, i))];
