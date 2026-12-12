// Countries of the Second World War as game data, independent of the two sides of a battle.
// A battle pairs two countries (side 1 and side 2); the country decides uniforms, weapons, vehicles,
// insignia and radio language. Equipment is dated, so a battle only offers what existed then.
// Data only (no rendering). Weapons marked `model: false` are catalogued but not yet built in game.

export type CountryId = 'PL' | 'DE' | 'SU' | 'US' | 'UK' | 'FR' | 'FI' | 'JP' | 'IT' | 'NO' | 'CA';

export interface Country {
  id: CountryId;
  name: string;
  army: string;
  /** Flag drawn as horizontal/vertical bands; `emblem` adds a simple symbol. */
  flag: { bands: string[]; vertical?: boolean; cross?: string; crossInner?: string; disc?: string; canton?: 'union' | 'stars' };
  /**
   * Insignia shown on vehicles and aircraft. For Germany the military Balkenkreuz is used rather than
   * the national flag of 1935-45.
   */
  insignia: string;
  /** Typical field uniform colour (sRGB hex) and helmet type, for the character builder. */
  uniform: number;
  helmet: 'wz31' | 'm35' | 'ssh40' | 'm1' | 'brodie' | 'adrian' | 'type90' | 'm33' | 'm23';
  language: string;
}

export const COUNTRIES: Record<CountryId, Country> = {
  PL: { id: 'PL', name: 'Poland', army: 'Wojsko Polskie', flag: { bands: ['#ffffff', '#dc143c'] }, insignia: 'Red-and-white checkerboard', uniform: 0x6b6a45, helmet: 'wz31', language: 'Polish' },
  DE: { id: 'DE', name: 'Germany', army: 'Wehrmacht', flag: { bands: ['#ffffff'], cross: '#111111', crossInner: '#ffffff' }, insignia: 'Balkenkreuz', uniform: 0x5f6556, helmet: 'm35', language: 'German' },
  SU: { id: 'SU', name: 'Soviet Union', army: 'Red Army', flag: { bands: ['#cc0000'] }, insignia: 'Red star', uniform: 0x7a7350, helmet: 'ssh40', language: 'Russian' },
  US: { id: 'US', name: 'United States', army: 'US Army and Marine Corps', flag: { bands: ['#b22234', '#ffffff', '#b22234', '#ffffff', '#b22234', '#ffffff', '#b22234'], canton: 'stars' }, insignia: 'White star', uniform: 0x6b6247, helmet: 'm1', language: 'English' },
  UK: { id: 'UK', name: 'United Kingdom', army: 'British Army', flag: { bands: ['#012169'], canton: 'union' }, insignia: 'Roundel', uniform: 0x6e6243, helmet: 'brodie', language: 'English' },
  FR: { id: 'FR', name: 'France', army: 'Armée de terre', flag: { bands: ['#0055a4', '#ffffff', '#ef4135'], vertical: true }, insignia: 'Tricolour roundel', uniform: 0x6f6a4c, helmet: 'adrian', language: 'French' },
  FI: { id: 'FI', name: 'Finland', army: 'Suomen armeija', flag: { bands: ['#ffffff'], cross: '#003580' }, insignia: 'Blue swastika (Finnish air force, pre-1945)', uniform: 0x6a6a5a, helmet: 'm35', language: 'Finnish' },
  JP: { id: 'JP', name: 'Japan', army: 'Imperial Japanese Army and Navy', flag: { bands: ['#ffffff'], disc: '#bc002d' }, insignia: 'Hinomaru', uniform: 0x7a6e48, helmet: 'type90', language: 'Japanese' },
  IT: { id: 'IT', name: 'Italy', army: 'Regio Esercito', flag: { bands: ['#009246', '#ffffff', '#ce2b37'], vertical: true }, insignia: 'Fasces roundel (air force)', uniform: 0x8a8266, helmet: 'm33', language: 'Italian' },
  NO: { id: 'NO', name: 'Norway', army: 'Hæren', flag: { bands: ['#ba0c2f'], cross: '#ffffff', crossInner: '#00205b' }, insignia: 'Roundel', uniform: 0x6b6a5a, helmet: 'm23', language: 'Norwegian' },
  CA: { id: 'CA', name: 'Canada', army: 'Canadian Army', flag: { bands: ['#c8102e'], canton: 'union' }, insignia: 'Roundel with maple leaf', uniform: 0x6e6243, helmet: 'brodie', language: 'English and French' },
};

export type WeaponClass = 'rifle' | 'semiRifle' | 'smg' | 'lmg' | 'hmg' | 'pistol' | 'shotgun' | 'atRifle' | 'atLauncher' | 'grenade' | 'smoke' | 'explosive';

export interface CatalogWeapon {
  id: string;
  name: string;
  country: CountryId;
  kind: WeaponClass;
  /** First year in front-line service with that country. */
  from: number;
  /** Last year (default 1945). */
  to?: number;
  cartridge: string;
  /** Exists in the game (stats in sim/infantry.ts and a model). */
  inGame?: boolean;
}

/**
 * Infantry weapons by country and service years. Sources: standard references on WWII small arms
 * (service entry dates are approximate to the year).
 */
export const CATALOG: CatalogWeapon[] = [
  // Poland
  { id: 'kbk_wz29', name: 'Karabinek wz. 29', country: 'PL', kind: 'rifle', from: 1930, cartridge: '7.92x57 mm', inGame: true },
  { id: 'kb_wz98a', name: 'Karabin wz. 98a', country: 'PL', kind: 'rifle', from: 1936, cartridge: '7.92x57 mm', inGame: true },
  { id: 'rkm_wz28', name: 'rkm wz. 28 (Browning)', country: 'PL', kind: 'lmg', from: 1928, cartridge: '7.92x57 mm', inGame: true },
  { id: 'kb_ppanc_wz35', name: 'Karabin przeciwpancerny wz. 35', country: 'PL', kind: 'atRifle', from: 1938, cartridge: '7.92x107 mm', inGame: true },
  { id: 'vis_wz35', name: 'Vis wz. 35', country: 'PL', kind: 'pistol', from: 1935, cartridge: '9x19 mm', inGame: true },
  { id: 'mors_wz39', name: 'Mors wz. 39', country: 'PL', kind: 'smg', from: 1939, cartridge: '9x19 mm', inGame: true },
  { id: 'sten_pl', name: 'Sten / Błyskawica (Home Army)', country: 'PL', kind: 'smg', from: 1943, cartridge: '9x19 mm' },
  // Germany
  { id: 'kar98k', name: 'Karabiner 98k', country: 'DE', kind: 'rifle', from: 1935, cartridge: '7.92x57 mm', inGame: true },
  { id: 'gew98', name: 'Gewehr 98', country: 'DE', kind: 'rifle', from: 1898, to: 1940, cartridge: '7.92x57 mm', inGame: true },
  { id: 'mp38', name: 'MP 38', country: 'DE', kind: 'smg', from: 1938, cartridge: '9x19 mm', inGame: true },
  { id: 'mp40', name: 'MP 40', country: 'DE', kind: 'smg', from: 1940, cartridge: '9x19 mm', inGame: true },
  { id: 'g43', name: 'Gewehr 43', country: 'DE', kind: 'semiRifle', from: 1943, cartridge: '7.92x57 mm', inGame: true },
  { id: 'g43_zf4', name: 'Gewehr 43 with ZF 4', country: 'DE', kind: 'semiRifle', from: 1944, cartridge: '7.92x57 mm', inGame: true },
  { id: 'stg44', name: 'StG 44', country: 'DE', kind: 'semiRifle', from: 1944, cartridge: '7.92x33 mm Kurz', inGame: true },
  { id: 'mg34', name: 'MG 34', country: 'DE', kind: 'lmg', from: 1936, cartridge: '7.92x57 mm', inGame: true },
  { id: 'mg42', name: 'MG 42', country: 'DE', kind: 'lmg', from: 1942, cartridge: '7.92x57 mm', inGame: true },
  { id: 'p08', name: 'Pistole 08', country: 'DE', kind: 'pistol', from: 1908, cartridge: '9x19 mm', inGame: true },
  { id: 'p38', name: 'Walther P38', country: 'DE', kind: 'pistol', from: 1940, cartridge: '9x19 mm', inGame: true },
  { id: 'pzb39', name: 'Panzerbüchse 39', country: 'DE', kind: 'atRifle', from: 1940, cartridge: '7.92x94 mm', inGame: true },
  { id: 'panzerfaust', name: 'Panzerfaust 30', country: 'DE', kind: 'atLauncher', from: 1943, cartridge: 'Shaped charge', inGame: true },
  { id: 'panzerschreck', name: 'Panzerschreck', country: 'DE', kind: 'atLauncher', from: 1943, cartridge: '88 mm rocket' },
  // Soviet Union
  { id: 'mosin9130', name: 'Mosin-Nagant M1891/30', country: 'SU', kind: 'rifle', from: 1930, cartridge: '7.62x54 mmR', inGame: true },
  { id: 'svt40', name: 'SVT-40', country: 'SU', kind: 'semiRifle', from: 1940, cartridge: '7.62x54 mmR' },
  { id: 'ppd40', name: 'PPD-40', country: 'SU', kind: 'smg', from: 1940, cartridge: '7.62x25 mm' },
  { id: 'ppsh41', name: 'PPSh-41', country: 'SU', kind: 'smg', from: 1941, cartridge: '7.62x25 mm', inGame: true },
  { id: 'pps43', name: 'PPS-43', country: 'SU', kind: 'smg', from: 1943, cartridge: '7.62x25 mm' },
  { id: 'dp27', name: 'DP-27 (in game: dp28)', country: 'SU', kind: 'lmg', from: 1928, cartridge: '7.62x54 mmR', inGame: true },
  { id: 'tt33', name: 'TT-33', country: 'SU', kind: 'pistol', from: 1933, cartridge: '7.62x25 mm', inGame: true },
  { id: 'ptrd41', name: 'PTRD-41', country: 'SU', kind: 'atRifle', from: 1941, cartridge: '14.5x114 mm', inGame: true },
  // United States
  { id: 'm1garand', name: 'M1 Garand', country: 'US', kind: 'semiRifle', from: 1937, cartridge: '.30-06', inGame: true },
  { id: 'm1903', name: 'M1903 Springfield', country: 'US', kind: 'rifle', from: 1903, cartridge: '.30-06' },
  { id: 'm1903a4', name: 'M1903A4 Springfield (sniper)', country: 'US', kind: 'rifle', from: 1943, cartridge: '.30-06', inGame: true },
  { id: 'm1carbine', name: 'M1 Carbine', country: 'US', kind: 'semiRifle', from: 1942, cartridge: '.30 Carbine', inGame: true },
  { id: 'thompson', name: 'Thompson M1A1', country: 'US', kind: 'smg', from: 1942, cartridge: '.45 ACP', inGame: true },
  { id: 'm3grease', name: 'M3 "Grease Gun"', country: 'US', kind: 'smg', from: 1943, cartridge: '.45 ACP' },
  { id: 'bar', name: 'M1918A2 BAR', country: 'US', kind: 'lmg', from: 1938, cartridge: '.30-06', inGame: true },
  { id: 'm1919', name: 'Browning M1919A4', country: 'US', kind: 'hmg', from: 1936, cartridge: '.30-06' },
  { id: 'm1911', name: 'M1911A1', country: 'US', kind: 'pistol', from: 1924, cartridge: '.45 ACP', inGame: true },
  { id: 'm97', name: 'Winchester M1897 trench gun', country: 'US', kind: 'shotgun', from: 1917, cartridge: '12 gauge' },
  { id: 'bazooka', name: 'M1A1 Bazooka', country: 'US', kind: 'atLauncher', from: 1943, cartridge: '2.36 in rocket', inGame: true },
  { id: 'mk2', name: 'Mk 2 fragmentation grenade', country: 'US', kind: 'grenade', from: 1918, cartridge: 'TNT (EC powder early)', inGame: true },
  // United Kingdom (and Canada, which used British weapons)
  { id: 'smle', name: 'Lee-Enfield No. 1 Mk III*', country: 'UK', kind: 'rifle', from: 1907, cartridge: '.303 British', inGame: true },
  { id: 'smle_t', name: 'Lee-Enfield No. 1 Mk III* (T)', country: 'UK', kind: 'rifle', from: 1915, cartridge: '.303 British', inGame: true },
  { id: 'no4', name: 'Lee-Enfield No. 4 Mk I', country: 'UK', kind: 'rifle', from: 1941, cartridge: '.303 British' },
  { id: 'sten', name: 'Sten Mk II', country: 'UK', kind: 'smg', from: 1941, cartridge: '9x19 mm' },
  { id: 'thompson_1928', name: 'Thompson M1928A1', country: 'UK', kind: 'smg', from: 1940, cartridge: '.45 ACP', inGame: true },
  { id: 'bren', name: 'Bren Mk I', country: 'UK', kind: 'lmg', from: 1938, cartridge: '.303 British', inGame: true },
  { id: 'enfield_no2', name: 'Enfield No. 2 Mk I* revolver', country: 'UK', kind: 'pistol', from: 1932, cartridge: '.38/200', inGame: true },
  { id: 'webley', name: 'Webley Mk VI', country: 'UK', kind: 'pistol', from: 1915, cartridge: '.455 Webley' },
  { id: 'boys', name: 'Boys anti-tank rifle Mk I', country: 'UK', kind: 'atRifle', from: 1937, to: 1943, cartridge: '.55 Boys', inGame: true },
  { id: 'no36', name: 'No. 36M Mills bomb', country: 'UK', kind: 'grenade', from: 1917, cartridge: 'Baratol', inGame: true },
  { id: 'piat', name: 'PIAT', country: 'UK', kind: 'atLauncher', from: 1943, cartridge: 'Shaped-charge bomb' },
  // France
  { id: 'mas36', name: 'MAS-36', country: 'FR', kind: 'rifle', from: 1937, cartridge: '7.5x54 mm' },
  { id: 'lebel', name: 'Lebel M1886/93', country: 'FR', kind: 'rifle', from: 1893, cartridge: '8x50 mmR' },
  { id: 'mas38', name: 'MAS-38', country: 'FR', kind: 'smg', from: 1939, cartridge: '7.65 mm Long' },
  { id: 'fm2429', name: 'FM 24/29', country: 'FR', kind: 'lmg', from: 1930, cartridge: '7.5x54 mm' },
  { id: 'mle1935', name: 'Modèle 1935A', country: 'FR', kind: 'pistol', from: 1937, cartridge: '7.65 mm Long' },
  // Finland
  { id: 'm2830', name: 'Mosin-Nagant M/28-30', country: 'FI', kind: 'rifle', from: 1930, cartridge: '7.62x53 mmR' },
  { id: 'suomi', name: 'Suomi KP/-31', country: 'FI', kind: 'smg', from: 1931, cartridge: '9x19 mm' },
  { id: 'lahti_saloranta', name: 'Lahti-Saloranta M/26', country: 'FI', kind: 'lmg', from: 1927, cartridge: '7.62x53 mmR' },
  { id: 'lahti_l35', name: 'Lahti L-35', country: 'FI', kind: 'pistol', from: 1935, cartridge: '9x19 mm' },
  { id: 'lahti_l39', name: 'Lahti L-39', country: 'FI', kind: 'atRifle', from: 1940, cartridge: '20x138 mmB' },
  // Japan
  { id: 'type38', name: 'Arisaka Type 38', country: 'JP', kind: 'rifle', from: 1906, cartridge: '6.5x50 mm', inGame: true },
  { id: 'type99', name: 'Arisaka Type 99', country: 'JP', kind: 'rifle', from: 1939, cartridge: '7.7x58 mm', inGame: true },
  { id: 'type97_sniper', name: 'Type 97 sniper rifle', country: 'JP', kind: 'rifle', from: 1937, cartridge: '6.5x50 mm', inGame: true },
  { id: 'type100', name: 'Type 100 SMG', country: 'JP', kind: 'smg', from: 1942, cartridge: '8x22 mm Nambu' },
  { id: 'type96', name: 'Type 96 LMG', country: 'JP', kind: 'lmg', from: 1936, cartridge: '6.5x50 mm', inGame: true },
  { id: 'type99lmg', name: 'Type 99 LMG', country: 'JP', kind: 'lmg', from: 1939, cartridge: '7.7x58 mm' },
  { id: 'type92hmg', name: 'Type 92 heavy machine gun', country: 'JP', kind: 'hmg', from: 1932, cartridge: '7.7x58 mm SR' },
  { id: 'nambu14', name: 'Nambu Type 14', country: 'JP', kind: 'pistol', from: 1925, cartridge: '8x22 mm Nambu', inGame: true },
  { id: 'type89', name: 'Type 89 grenade discharger', country: 'JP', kind: 'explosive', from: 1929, cartridge: '50 mm Type 89 shell', inGame: true },
  { id: 'type97', name: 'Type 97 hand grenade', country: 'JP', kind: 'grenade', from: 1937, cartridge: 'TNT', inGame: true },
  { id: 'type99_mine', name: 'Type 99 magnetic mine', country: 'JP', kind: 'grenade', from: 1939, cartridge: 'TNT / cyclonite', inGame: true },
  // Italy
  { id: 'carcano', name: 'Carcano M91/38', country: 'IT', kind: 'rifle', from: 1938, cartridge: '6.5x52 mm' },
  { id: 'mab38', name: 'Beretta MAB 38', country: 'IT', kind: 'smg', from: 1938, cartridge: '9 mm M38' },
  { id: 'breda30', name: 'Breda 30', country: 'IT', kind: 'lmg', from: 1930, cartridge: '6.5x52 mm' },
  { id: 'beretta34', name: 'Beretta M1934', country: 'IT', kind: 'pistol', from: 1934, cartridge: '9 mm Corto' },
  // Norway
  { id: 'krag', name: 'Krag-Jørgensen M1894', country: 'NO', kind: 'rifle', from: 1896, cartridge: '6.5x55 mm' },
  { id: 'madsen', name: 'Madsen M/22', country: 'NO', kind: 'lmg', from: 1922, cartridge: '6.5x55 mm' },
  { id: 'colt1914', name: 'Kongsberg Colt M/1914', country: 'NO', kind: 'pistol', from: 1917, cartridge: '.45 ACP' },
];

/** Weapons a country fielded in a given year. Canada draws on British equipment. */
export function weaponsFor(country: CountryId, year: number): CatalogWeapon[] {
  const src: CountryId = country === 'CA' ? 'UK' : country;
  return CATALOG.filter((w) => w.country === src && w.from <= year && (w.to ?? 1945) >= year);
}
