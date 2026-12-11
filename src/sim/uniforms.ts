// Soldier appearance options by nation (customisation and AI variety). Data only.
import { Faction } from './ballistics';
import type { CountryId } from './countries';
import { nationOf } from './nations';

export interface UniformOption {
  name: string;
  note: string;
  color: number;
  /** Long greatcoat over the tunic. */
  coat?: boolean;
}

/** helmetUS: the M1, drawn with the round wz. 31 helmet meshes until the US soldier model exists (TODO part 2). */
export type HeadgearKind = 'helmetPL' | 'helmetDE' | 'capPL' | 'capDE' | 'helmetUS';

export interface HeadgearOption {
  name: string;
  note: string;
  kind: HeadgearKind;
  /** Foliage tucked into a band or net for camouflage. */
  foliage?: boolean;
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

/** United States, 1944 (placeholder look: olive drab on the existing soldier model; TODO part 2). */
const US_UNIFORMS: UniformOption[] = [
  { name: 'M1941 field jacket', note: 'Olive drab field jacket over wool shirt and trousers, Normandy 1944.', color: 0x6b6247 },
  { name: 'Assault jacket', note: 'Impregnated olive drab herringbone twill of the D-Day assault waves.', color: 0x5e5f44 },
  { name: 'Faded M1941', note: 'The same jacket, washed out by salt water and weeks in the field.', color: 0x7c7458 },
];
const US_HEADGEAR: HeadgearOption[] = [
  { name: 'M1 helmet', note: 'American steel helmet with its liner and chin strap.', kind: 'helmetUS' },
  { name: 'M1 helmet with net', note: 'Camouflage net with scrim and foliage.', kind: 'helmetUS', foliage: true },
];

const NATION_UNIFORMS: Partial<Record<CountryId, UniformOption[]>> = { PL: UNIFORMS[Faction.Poland], DE: UNIFORMS[Faction.Germany], US: US_UNIFORMS };
const NATION_HEADGEAR: Partial<Record<CountryId, HeadgearOption[]>> = { PL: HEADGEAR[Faction.Poland], DE: HEADGEAR[Faction.Germany], US: US_HEADGEAR };

/** Uniforms of the nation playing a team in the active battle (the team's 1939 ones if it has none yet). */
export const uniformsFor = (f: Faction): UniformOption[] => NATION_UNIFORMS[nationOf(f)] ?? UNIFORMS[f] ?? UNIFORMS[Faction.Poland];
export const headgearFor = (f: Faction): HeadgearOption[] => NATION_HEADGEAR[nationOf(f)] ?? HEADGEAR[f] ?? HEADGEAR[Faction.Poland];

export const FACES: FaceOption[] = [
  { name: 'Fair', skin: 0xe0b08a },
  { name: 'Weathered', skin: 0xc8946c, moustache: true },
  { name: 'Ruddy', skin: 0xd99f80 },
  { name: 'Olive', skin: 0xbf8f68 },
];

export const pickIndex = <T>(list: T[], i: number): T => list[Math.max(0, Math.min(list.length - 1, i))];
