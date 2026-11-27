// Procedural textures and a shared material palette. Everything is generated at runtime, so the game
// needs no downloaded art. These are clearly-identifiable placeholders listed in DEVELOPMENT_STATUS.md.
import {
  CanvasTexture, Color, DoubleSide, MeshBasicMaterial, MeshStandardMaterial, MeshStandardMaterialParameters, RepeatWrapping,
  SRGBColorSpace, Texture,
} from 'three';

const cache = new Map<string, MeshStandardMaterial>();

/** Shared lit material per colour (and optional parameters). */
export function mat(color: number, params: MeshStandardMaterialParameters = {}): MeshStandardMaterial {
  const key = `${color}|${JSON.stringify(params)}`;
  let m = cache.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.0, ...params });
    cache.set(key, m);
  }
  return m;
}

export const PALETTE = {
  concrete: 0x9b9789,
  concreteDark: 0x6f6c63,
  brick: 0x8a4a35,
  brickDark: 0x6b3a2a,
  wood: 0x6d5236,
  woodDark: 0x4a3826,
  roofTile: 0x7a3b2c,
  roofThatch: 0x8b7a4e,
  plaster: 0xc9bfa6,
  earth: 0x6b5a40,
  sandbag: 0xa39270,
  steel: 0x4d5052,
  shipGrey: 0x7c8487,
  rail: 0x3b3733,
  plUniform: 0x6b6a3e,
  plHelmet: 0x5c5d39,
  deUniform: 0x5d6455,
  deHelmet: 0x4c5246,
  skin: 0xc79c7d,
  boots: 0x2b2118,
  leather: 0x3d2c1e,
  glass: 0x1d2a33,
};

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

let groundDetail: Texture | null = null;
/** Grey grain texture multiplied over terrain vertex colours. */
export function groundDetailTexture(): Texture {
  if (groundDetail) return groundDetail;
  const [c, ctx] = canvas(256, 256);
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) {
    const v = 200 + Math.random() * 55 - ((i * 7919) % 13 === 0 ? 40 : 0);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // a few darker blotches (stones, grass tufts)
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.1})`;
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  groundDetail = t;
  return t;
}

let soft: Texture | null = null;
/** Soft round sprite for smoke, dust and fire. */
export function softParticleTexture(): Texture {
  if (soft) return soft;
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  soft = new CanvasTexture(c);
  return soft;
}

/** Polish air force checkerboard (szachownica). */
export function szachownicaMaterial(): MeshBasicMaterial {
  const [c, ctx] = canvas(64, 64);
  const s = 16;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#d4d0c8' : '#b3262b';
      ctx.fillRect(x * s, y * s, s, s);
    }
  }
  ctx.strokeStyle = '#b3262b';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 61, 61);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshBasicMaterial({ map: t, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** German 1939 Balkenkreuz (straight-armed cross); no other insignia are used. */
export function balkenkreuzMaterial(): MeshBasicMaterial {
  const [c, ctx] = canvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#f2f2ee';
  ctx.fillRect(22, 4, 20, 56);
  ctx.fillRect(4, 22, 56, 20);
  ctx.fillStyle = '#111111';
  ctx.fillRect(27, 8, 10, 48);
  ctx.fillRect(8, 27, 48, 10);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshBasicMaterial({ map: t, transparent: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** White tank cross (as painted on German tanks in Poland). */
export function tankCrossMaterial(): MeshBasicMaterial {
  const [c, ctx] = canvas(64, 64);
  ctx.fillStyle = '#e8e8e2';
  ctx.fillRect(26, 6, 12, 52);
  ctx.fillRect(6, 26, 52, 12);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshBasicMaterial({ map: t, transparent: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** Polish national flag (white over red). */
export function polishFlagMaterial(): MeshStandardMaterial {
  const [c, ctx] = canvas(64, 40);
  ctx.fillStyle = '#e9e6df';
  ctx.fillRect(0, 0, 64, 20);
  ctx.fillStyle = '#c0242d';
  ctx.fillRect(0, 20, 64, 20);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, side: DoubleSide, roughness: 0.9 });
}

export function jitterColor(hex: number, amount: number, rnd: () => number): Color {
  const c = new Color(hex);
  const k = 1 + (rnd() - 0.5) * amount;
  return c.multiplyScalar(k);
}
