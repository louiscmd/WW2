// Paint schemes for aircraft and tanks. The same materials are used by the 3D hangar/garage preview
// and by the vehicles in the battle, so what the player selects is what flies and drives.
// Colours are approximations of the period finishes, described in the notes.
import { CanvasTexture, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { Faction } from '../sim/ballistics';
import type { AircraftSpec } from '../sim/flight';
import type { TankSpec } from '../sim/armor';
import { Rng } from '../core/math';
import type { CountryId } from '../sim/countries';

export interface Scheme {
  name: string;
  note: string;
  top: number;
  top2?: number;
  top3?: number;
  pattern: 'solid' | 'splinter' | 'mottle' | 'patches';
  bottom: number;
  insignia: boolean;
}

export const AIRCRAFT_SCHEMES: Record<number, Scheme[]> = {
  [Faction.Poland]: [
    { name: 'Standard 1939', note: 'Khaki-olive upper surfaces, light blue-grey undersides, red-and-white checkerboard.', top: 0x5a5c3a, pattern: 'solid', bottom: 0x8c9496, insignia: true },
    { name: 'Weathered field finish', note: 'The same khaki finish after a summer at dispersed field airfields: faded and patchy.', top: 0x62623f, top2: 0x535436, pattern: 'mottle', bottom: 0x949b9c, insignia: true },
  ],
  [Faction.Germany]: [
    { name: 'RLM 70/71 splinter', note: 'Black-green and dark green angular splinter on the upper surfaces, RLM 65 light blue undersides.', top: 0x2f3a2e, top2: 0x3e4a35, pattern: 'splinter', bottom: 0x9fb4c2, insignia: true },
    { name: 'RLM 70 overall', note: 'Black-green upper surfaces without a splinter pattern, RLM 65 undersides.', top: 0x2c372c, pattern: 'solid', bottom: 0x9fb4c2, insignia: true },
  ],
};

export const TANK_SCHEMES: Record<number, Scheme[]> = {
  [Faction.Poland]: [
    { name: '1936 three-tone', note: 'Polish disruptive camouflage: sand, green and brown patches separated by dark lines.', top: 0x7a7550, top2: 0x4b5a32, top3: 0x5d4632, pattern: 'patches', bottom: 0x55593a, insignia: false },
    { name: 'Khaki overall', note: 'Plain khaki-green finish.', top: 0x55593a, pattern: 'solid', bottom: 0x55593a, insignia: false },
  ],
  [Faction.Germany]: [
    { name: 'Dark grey and brown', note: '1937 pattern: dark grey with about one third dark brown patches.', top: 0x4b4f4d, top2: 0x4a3f33, pattern: 'patches', bottom: 0x4b4f4d, insignia: true },
    { name: 'Dark grey overall', note: 'Plain dark grey (Panzergrau).', top: 0x4b4f4d, pattern: 'solid', bottom: 0x4b4f4d, insignia: true },
  ],
};

/**
 * Tanks of the other nations (the 1944 battles), by nation: the US Army's olive drab (Olive Drab No. 9 / FS 33070,
 * here as it reads in the sun, worn and salt-stained after the crossing).
 */
export const NATION_TANK_SCHEMES: Partial<Record<CountryId, Scheme[]>> = {
  US: [
    { name: 'Olive drab', note: 'US Army Olive Drab No. 9 overall, white Allied stars.', top: 0x45462a, pattern: 'solid', bottom: 0x45462a, insignia: true },
    { name: 'Olive drab, mud-spattered', note: 'Olive drab with the dried mud and salt of the crossing and the beach.', top: 0x45462a, top2: 0x6a604a, pattern: 'mottle', bottom: 0x45462a, insignia: true },
  ],
};

/** Paint schemes offered for a tank: its nation's (1944 tanks), else its side's 1939 schemes. */
export function tankSchemes(t: TankSpec): Scheme[] {
  return (t.nation && NATION_TANK_SCHEMES[t.nation]) || TANK_SCHEMES[t.side];
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const cache = new Map<string, MeshStandardMaterial>();

function patternTexture(s: Scheme, seed: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = hex(s.top);
  g.fillRect(0, 0, 256, 256);
  const rng = new Rng(seed);
  if (s.pattern === 'splinter' && s.top2 !== undefined) {
    g.fillStyle = hex(s.top2);
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      const x = rng.range(-40, 256), y = rng.range(-40, 256);
      g.moveTo(x, y);
      for (let k = 0; k < 3; k++) g.lineTo(x + rng.range(-20, 140), y + rng.range(-20, 140));
      g.closePath();
      g.fill();
    }
  } else if (s.pattern === 'mottle' && s.top2 !== undefined) {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = hex(s.top2);
      g.globalAlpha = 0.25 + rng.next() * 0.35;
      g.beginPath();
      g.arc(rng.range(0, 256), rng.range(0, 256), rng.range(3, 14), 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  } else if (s.pattern === 'patches' && s.top2 !== undefined) {
    const colors = [s.top2, s.top3 ?? s.top2];
    for (let i = 0; i < 14; i++) {
      g.fillStyle = hex(colors[i % colors.length]);
      g.beginPath();
      const cx = rng.range(0, 256), cy = rng.range(0, 256);
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2, r = rng.range(18, 48);
        if (k === 0) g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        else g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      if (s.top3 !== undefined) {
        g.strokeStyle = '#1e1c17';
        g.lineWidth = 2;
        g.stroke();
      }
    }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

function materialFor(s: Scheme, key: string, seed: number): MeshStandardMaterial {
  let m = cache.get(key);
  if (m) return m;
  if (s.pattern === 'solid') m = new MeshStandardMaterial({ color: s.top, roughness: 0.72, metalness: 0.15 });
  else m = new MeshStandardMaterial({ map: patternTexture(s, seed), roughness: 0.72, metalness: 0.15 });
  cache.set(key, m);
  return m;
}

export function paintScheme(a: AircraftSpec, index: number): Scheme & { material: MeshStandardMaterial } {
  const list = AIRCRAFT_SCHEMES[a.side];
  const s = list[Math.max(0, Math.min(list.length - 1, index))];
  return { ...s, material: materialFor(s, `air:${a.side}:${s.name}`, 11 + index) };
}

export function tankScheme(t: TankSpec, index: number): Scheme & { material: MeshStandardMaterial } {
  const list = tankSchemes(t);
  const s = list[Math.max(0, Math.min(list.length - 1, index))];
  return { ...s, material: materialFor(s, `tank:${t.nation ?? t.side}:${s.name}`, 29 + index) };
}
