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

## Status by part (27 November 2026, evening)

"Tested" below means checked in the running game in the browser on this Mac (screenshots, scripted runs of the real
battle code, unit tests). Nothing here has been tried on your Windows PC yet, and nothing has been judged by ear.

| Part | Status | What exists now | What is missing |
|---|---|---|---|
| 1. Technical audit | **Done** | The audit above. | Re-measure on the Windows PC. |
| 2. Campaign 1939-1945 | **Partial** | Data for 11 countries (`sim/countries.ts`) and the 27 battles with the matchups that really fought there (`game/battles.ts`). Story Mode has a **battle library** tab: battles by year, flags, matchups, honest status ("Playable" / "In development"), filter by country. **Story Mode is infantry only**: "First Day" (was an air mission) is now the defence of a railway town under dive-bomber raids; "Bzura" (was tank-led) is an infantry assault across the river. Both load, fight and run their scripted events in tests. | 24 of 27 battles are not playable yet. Only Polish and German soldiers, uniforms and weapons exist. The railway town reuses the large countryside map, whose houses were built to be seen from the air. |
| 3. Real 3D models | **Partial** | 11 weapons modelled in Blender with baked PBR textures and a low-detail version: Kar 98k, Kar 98k (ZF, scope on high mounts), Gewehr 98 (long barrel, Lange sight, straight bolt), kbk wz. 29, wz. 29 scoped, kb wz. 98a, MP 38, **MG 34** (perforated jacket, belt drum, bipod), **Browning wz. 28**, Vis wz. 35, **Pistole 08**. One rigged soldier (20 bones) with Polish and German kit; **hands are now modelled as fists** and close round the grip and fore-end. | PzB 38, wz. 35 anti-tank rifle and ckm wz. 30 have no model (soldiers carrying them show no weapon; dropped ones show a wrapped bundle). The P08 is simpler than the rifles. No face detail, no buildings or terrain in the new standard yet: buildings are still boxes. |
| 4. Ballistics and gunfire | **Partial, needs testing by ear** | Unchanged from the previous pass: trajectory-based cracks and whizzes, impacts per material, ricochets. | Ejected cases, chamber state, recorded sounds (needs your permission to download). |
| 5. Animation | **Partial** | Locomotion clips blended by speed and advanced by distance travelled (feet do not slide by construction); two-bone arm IK; hands oriented on the weapon with the wrist kept near straight. Soldiers **climb over low walls and sandbags** (0.4-1.25 m) with a short arc. | Foot IK on slopes, prone, reload and climbing animations (the climb uses the crouch pose), death variety. |
| 6. AI | **Done for navigation and getting stuck** (tested) | Thin walls no longer fall between grid cells (3x3 sampling); doorways are carved through walls and waypoints snapped to the door axis; lintels walkable; a barracks door that opened into a wall was turned. Stuck recovery escalates: re-plan, detour, another position, ask the squad, hold and fight where he stands. Defence spots snap to walkable ground. AI climbs over low obstacles when blocked. Vehicles use their own coarse grid; infantry a 2 m grid everywhere. Results: soldiers leave and enter Guardhouse No. 1 with no stuck events; Westerplatte 120 s, 30 soldiers: 0 stuck events; Bzura 90 s: 35 stuck events before climbing, **0 after** (14 climbs); unreachable goal: escalates through all 5 levels to "hold (blocked)". 4 navigation unit tests. | Navigation mesh (recast) and crowd avoidance; flanking and room-clearing tactics. |
| 7. Sound | **Partial, needs testing by ear** | Synthesised layered gunfire, distance layers, reverb by surroundings, occlusion (previous pass). | Recorded sounds would be much better. |
| 8. Explosions, smoke, destruction | **Not started** in this phase | | |
| 9. Vehicles and aircraft | **Not started** in this phase | | |
| 10. Weather, vegetation, lighting | **Partial** | The first-person arms and weapon are now lit by the world's own sun, sky and reflections, and darken when a wall or roof is between you and the sun (they were lit 2.5x too brightly, which made sleeves look white). | Weather, wet ground, vegetation reacting to movement. |
| 11. Character and weapon presentation | **Partial** | Large **3D weapon view** in the crate (the real model, studio light, drag to turn, wheel to zoom) with country, type, cartridge, magazine, action, muzzle velocity, rate of fire, weight, length and a short history. | Character selection by country with 3D presentation. |
| 12. Inventory | **Done** (tested; 12 unit tests) | Crates hold counted stock. **Taking one item changes only that item**: a new rifle replaces the rifle and the old one goes back in the crate; a pistol goes to the sidearm slot; cartridge packets fill the pouches of the weapon that fires them (spare rounds move to a new weapon of the same calibre); grenades stack by type; dressings, kits (more for medics and engineers) and binoculars; **32 kg load limit**. Click takes one, Shift-click takes all that fit, click your own item to put it back, "Fill ammunition". Main-base crates are resupplied (one item every 12 s). **X drops the item in hand; F picks items up from the ground** (a weapon swaps with yours, which is left there). | The dead do not yet leave their weapons; no drag and drop. |
| 13. Spawns and transport | **Not started** in this phase | | |
| 14. UI | **Partial** | New crate screen and battle library. | The rest of the menus are unchanged. |
| 15. Performance | **Partial** | Measured on this Mac at Westerplatte with 31 soldiers: draw calls **1,560 -> 1,050**, triangles **2.5 M -> 1.5 M** (distant soldiers skip the shadow pass), simulation 0.3 ms per frame. **Memory leak fixed**: each battle restart left ~355 textures on the GPU (every skinned part of every soldier had its own skeleton and bone texture); now one skeleton per soldier, freed with the battle (texture count stays at ~92 after three restarts). | Frame rate could not be measured here (the app's preview pane runs at about 30 fps). Draw calls are still high: merging each soldier's material groups and lower-detail models for distant soldiers are next. Needs a run on the Windows PC. |
| 16. Plan and honest status | **Done** | This file. | |

### Added on 27 November 2026 (night): vehicles, Battle Mode maps, multiplayer

| Area | Status | What exists now | What is missing |
|---|---|---|---|
| Story maps in Battle Mode | **Done** (loaded and played in tests) | Infantry mode lists The Railway Town, Bzura: Across the River, Warsaw Barricades and Last Resistance next to Westerplatte; each playable from either side, with the map's artillery and air raids but without the story characters. | |
| Vehicle models | **Done** (12 models, checked in renders and in the game) | `tools/blender/vehicles.py`: lorries PF 621, Opel Blitz, Henschel 33 (six wheels); cars PF 508 Łazik, Horch 901, Stoewer R 180; motorcycles Sokół 1000 and BMW R 12 with sidecars, Sokół 600, DKW NZ 350; Polish and German army bicycles. Lofted bonnets and mudguards, glazed hollow cabs, treaded tyres, wire-spoked wheels, plank beds with benches and canopy hoops, baked paint with chips and mud. Wheels spin, front wheels and handlebars steer, bicycle cranks turn. | Tanks and aircraft are still the older code-built models. Seated people in vehicles are still simple box figures. No interior detail beyond seats and steering wheels. |
| New vehicle types and transport choice | **Done** (unit tests: road speed, off-road slower) | Bicycles (pedal power, no fuel), solo motorcycles, Stoewer light car, Henschel six-wheeler; lorries seat 8-12 players on bed benches. The deploy screen offers transport per spawn point (forward positions: bicycles and motorcycles; main base: everything) and you start at the wheel. Rough ground limits speed (field 55, forest 30 km/h). | |
| Multiplayer | **Partial, works between two browser tabs on this Mac** | Rooms with a five-letter code over your Supabase project (Realtime broadcast and presence). The host runs AI, tanks, objectives and events; guests mirror them. Each player sends 5 bundled messages a second. Shots and grenades are re-fired on every machine; damage is applied by the victim's own machine. Shared vehicles: guests can ride in the back of another player's lorry. Tested: lobby and player list, start, puppets on both sides, a guest's shots killing the host's soldier (kill credit, kill feed and tickets on both), riding in the host's lorry while he drives, leaving. | **Not yet tried between two different computers or networks.** Up to 4 players (free plan: 100 messages a second, 2 million a month, about 46 hours of two-player play). Aircraft of air raids are not shown to guests (their bombs are). Guests cannot drive another player's vehicle, only ride. With lag, shooters may miss fast-moving targets (damage favours the victim's view). No voice chat, no server browser, no anti-cheat. |

### Checked on 28 November 2026: multiplayer on the Windows PC

Two players in two browser tabs on the Windows PC, against the live Supabase project (Westerplatte, host Poland, guest Germany).

| Check | Result |
|---|---|
| Lobby: host, join by code, player list on both, start | Works |
| Loading the battle | **Was broken, fixed.** Every battle (single player too) hung on "Loading" on 48 kHz sound devices, which most Windows PCs have: the sound bank is rendered at 44.1 kHz and the browser refused it as reverb (`ConvolverNode` sample-rate mismatch). The audio context now runs at 44.1 kHz (the browser resamples), a reverb failure plays dry instead of throwing, and a sound failure can no longer stop a battle from loading. The Mac runs at 44.1 kHz, which is why it never showed there. |
| Players see each other move; AI, tickets and kill feed mirrored | Works |
| Guest shoots host: victim-side damage, kill credit, kill feed, tickets | Works on both machines |
| Respawn: old body stays, new life appears | Works |
| Guest spawns with a car from the motor pool and drives it; host sees car and driver | Works |
| Guest rides in the host's lorry, the host drives it, guest gets out beside it | Works |
| Grenades replicated, credited to the thrower | Works |
| Host leaves | **Was a dead end, fixed.** Guests got a radio line but stayed in a frozen battle (no AI, no objectives). Now the radio says the battle ends, and five seconds later the guest is back on the Multiplayer page with an explanation. |

Still not tried: two different computers or networks, real mouse and keyboard play (the tests drove the game from the console because the test browser was in the background), more than two players.

### Next, in order
1. Test on the Windows PC: frame rate, the crate, climbing, the two converted missions, and a multiplayer game between two computers (two tabs on one PC done on 28 November).
2. Models for the PzB 38, wz. 35 anti-tank rifle and ckm wz. 30; one building and one environment to the new standard.
3. Soldier draw-call reduction (merged materials, distant LOD).
4. With your permission: CC0 textures (ambientCG, Poly Haven) and recorded gunfire (Sonniss GDC bundles).
