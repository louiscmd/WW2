// Soldier appearance options of September 1939 (customisation and AI variety). Data only.
import { Faction } from './ballistics';

export interface UniformOption {
  name: string;
  note: string;
  color: number;
  /** Long greatcoat over the tunic. */
  coat?: boolean;
}

export type HeadgearKind = 'helmetPL' | 'helmetDE' | 'capPL' | 'capDE';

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

export const FACES: FaceOption[] = [
  { name: 'Fair', skin: 0xe0b08a },
  { name: 'Weathered', skin: 0xc8946c, moustache: true },
  { name: 'Ruddy', skin: 0xd99f80 },
  { name: 'Olive', skin: 0xbf8f68 },
];

export const pickIndex = <T>(list: T[], i: number): T => list[Math.max(0, Math.min(list.length - 1, i))];
