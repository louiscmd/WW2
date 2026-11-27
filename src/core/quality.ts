// Graphics and AI scalability presets. Every rendering system reads its budgets from here so the
// same world scales from integrated laptop GPUs (Low) to desktop GPUs (Ultra) without removing content:
// lower presets draw detail over shorter distances instead of deleting it.
import { settings } from './settings';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type AiDensity = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityProfile {
  /** Max device pixel ratio and an extra internal resolution scale. */
  pixelRatioCap: number;
  renderScale: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Half-size of the sun shadow frustum around the camera (m). */
  shadowRange: number;
  /** Multiplier on terrain LOD switch distances. */
  terrainLod: number;
  /** Detailed trees are drawn within this distance; simplified trees up to treeFar. */
  treeNear: number;
  treeFar: number;
  /** Grass clumps around the camera. */
  grassRadius: number;
  grassDensity: number;
  maxParticles: number;
  antialias: boolean;
}

export const QUALITY: Record<GraphicsQuality, QualityProfile> = {
  low: { pixelRatioCap: 1, renderScale: 0.7, shadows: false, shadowMapSize: 512, shadowRange: 40, terrainLod: 0.55, treeNear: 110, treeFar: 900, grassRadius: 0, grassDensity: 0, maxParticles: 500, antialias: false },
  medium: { pixelRatioCap: 1, renderScale: 0.9, shadows: true, shadowMapSize: 1024, shadowRange: 50, terrainLod: 0.8, treeNear: 200, treeFar: 1700, grassRadius: 28, grassDensity: 0.45, maxParticles: 900, antialias: true },
  high: { pixelRatioCap: 1.5, renderScale: 1, shadows: true, shadowMapSize: 2048, shadowRange: 70, terrainLod: 1, treeNear: 300, treeFar: 2600, grassRadius: 42, grassDensity: 0.75, maxParticles: 1400, antialias: true },
  ultra: { pixelRatioCap: 2, renderScale: 1, shadows: true, shadowMapSize: 4096, shadowRange: 95, terrainLod: 1.5, treeNear: 450, treeFar: 3600, grassRadius: 60, grassDensity: 1, maxParticles: 2000, antialias: true },
};

/** Infantry alive at once per side, multiplied with each mission's base numbers. */
export const AI_DENSITY: Record<AiDensity, number> = { low: 0.6, medium: 1, high: 1.6, ultra: 2.4 };

export const quality = (): QualityProfile => QUALITY[settings.quality] ?? QUALITY.high;
export const aiDensity = (): number => AI_DENSITY[settings.aiDensity] ?? 1;
