# Realism upgrade and WWII expansion: status

This file tracks the "full WWII game expansion and realism overhaul" (1939-1945). The earlier overhaul is in
[UPGRADE_STATUS.md](UPGRADE_STATUS.md). Statuses: **Done** (works in the game and was tested there), **Partial**
(what is missing is listed), **Not started**, **Needs assets** (works, but final quality needs authored art or
recordings), **Needs testing** (written, not yet verified in play).

## Part 1: technical audit (27 November 2026)

### What the game is built on

| Area | What exists | Notes |
|---|---|---|
| Engine | None: a custom game on **Three.js 0.187** (WebGL 2) | Not Unreal or Unity. Runs in the browser, built with **Vite 8**, deployed on Vercel. |
| Language | **TypeScript 5.9** (strict), about 17 700 lines | Unit tests with Vitest (92). |
| Rendering | Forward PBR (`MeshStandardMaterial`), PCF soft shadows, ACES tone mapping, sky shader, splat-mapped streamed terrain with 4 LODs, instanced trees and grass with wind in the vertex shader | No post-processing (no ambient occlusion, bloom, anti-aliasing beyond MSAA), no decals, no shadow cascades. |
| Physics | Custom: heightfield plus oriented boxes (`world/collision.ts`), kinematic character, custom drive models for tanks and wheeled vehicles, a 6-degree-of-freedom flight model per aircraft | No rigid-body engine. Debris and grenades use simple custom integration. |
| Character controller | Kinematic cylinder (`entities/soldier.ts`): walk, sprint, crouch, jump, step-up, slopes | No prone, vaulting or ladders. |
| Animation | **No skeletal animation.** A soldier is about 25 boxes and spheres whose rotations are set in code | The leg swing does not match the distance travelled, so feet slide. Far soldiers update their pose less often. **Needs replacement.** |
| AI | Per-soldier perception/decision/action, squads with bounding fire teams and suppression (`ai/`) | Works, but navigation is the weak point (below). |
| Navigation | Uniform grid A* (`world/nav.ts`), 2 m cells at Westerplatte and Warsaw, 4 m at Bzura, obstacles inflated by the soldier radius | Doorways of 1.2 m are narrower than a cell plus inflation, so **bunker and blockhouse interiors are cut off from the grid**: soldiers inside cannot plan a way out. Stuck recovery is only a sidestep. **Needs replacement.** |
| Weapons and ballistics | Real projectiles: muzzle velocity, gravity, G7-style drag, travel time, material penetration, armour penetration and ricochet, tracers | Good base. Missing: per-surface impact effects and sounds, ejected cases, chamber/bolt state, trajectory-based near-miss sounds. |
| Vehicles and aircraft | Tanks (track drive, turret, gun laying, armour), six wheeled vehicles, nine aircraft with component damage | Tanks feel too light (no suspension or track slip). |
| Sound | Web Audio, **everything synthesised at runtime** from noise and oscillators | Gunshots are 0.05-0.25 s filtered noise bursts: that is the "little click". No reverb, no distance layers, no surface-dependent impacts. Near miss is one generic sound when a bullet passes within 2 m. **Needs replacement.** |
| Environment and weather | One fixed atmosphere per mission (sun, fog). Wind sway on trees and grass | No weather, rain, snow, wet ground, footprints or vegetation reactions. |
| Inventory and UI | DOM menus, canvas HUD, 6 fixed inventory slots | The crate replaces the whole loadout; there is no item pickup or drop; weapon "icons" are drawn rectangles. |
| Assets | **None from outside.** All meshes are built from Three.js primitives in code; textures are drawn on canvases | This is the main reason the game looks blocky. |
| Countries | Two: `Faction.Poland` and `Faction.Germany` are both the team and the nationality | Needs a country layer separate from the two sides of a battle. |
| Performance (M4 Mac) | Westerplatte about 7 ms GPU, 750-1 100 draw calls, AI and physics 0.1-0.25 ms, load 0.4-2.6 s | Draw calls come from the many small parts of each soldier and vehicle. Not measured on the user's Windows PC. |

### Tools available and needed

| Tool | Status | Use |
|---|---|---|
| **Blender 5.3** | Installed on this Mac; runs headless with Python | Modelling, UV unwrapping, baking PBR textures and normal maps, rigging, keyframe animation, glTF export. Models are written as Python scripts in `tools/blender/`, so they are reproducible and versioned. |
| **REAPER** | Installed | Editing recorded audio if we use recordings. |
| ffmpeg | Installed | Converting audio to compressed formats for the web. |
| glTF (`.glb`) loading | Built into Three.js (`GLTFLoader`) | Loading the Blender exports. |
| recast-navigation (WASM, MIT licence) | Not installed (npm, about 1 MB) | Navigation meshes and crowd avoidance, the proper replacement for the grid (Part 6). |

### What code cannot produce, and what it would take

- **Photoreal faces, hands and fabric folds** like the reference screenshots need sculpting or 3D scans. Scripted Blender
  models give correct shapes, proportions and baked materials, but not scanned detail. Options: CC0 base characters
  (for example Quaternius "Universal Base Characters"), scanned or purchased WWII character packs, or an artist.
- **Natural motion** comes from motion capture. Scripted keyframe cycles fix sliding feet and give real walking,
  running and crouching; mocap (Mixamo needs an Adobe account; commercial mocap packs) would look better.
- **Convincing gunfire** is best built from licensed recordings (for example the free, royalty-free Sonniss GDC
  bundles, or CC0 recordings on freesound.org, which needs an account). Synthesis can be greatly improved but not
  match a recording of a real Kar98k.
- **Photoreal PBR surfaces** (brick, plaster, wood, soil) are available free under CC0 from ambientCG and Poly Haven.
  Downloading them needs your permission; until then textures are generated and baked in Blender.

## Plan

Following your recommendation, one small section is finished to a high standard first (a vertical slice), and only then
is the same standard spread across the game:

1. Foundations: country and battle data for 11 countries and the 27 battles.
2. Vertical slice: three properly modelled weapons, a rigged and animated soldier, real-sounding gunfire and bullet
   cracks, AI that does not get stuck, the crate inventory with individual items and 3D previews.
3. Then: buildings, environments, weather, the new battles one at a time.

## Status by part

Filled in as each piece is built and tested; see the sections below.
