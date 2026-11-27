# Development status

_Last updated: 27 November 2026. Milestone 1 is described below. The realism overhaul that followed
(performance, terrain, air theatre, spawns, crates, map, vehicles, squads, story mode, customisation,
accounts, main menu, sound) is tracked feature by feature in [UPGRADE_STATUS.md](UPGRADE_STATUS.md)._

Platform decision: the original brief named Unreal Engine 5. The development machine has no Unreal Engine or Xcode and about 3 GB of free disk space, and the owner chose a **web game** instead. The stack is TypeScript, Three.js (rendering), Vite (dev server and build) and Vitest (tests). The simulation code is engine-independent, so it could be ported if the project ever moves to a native engine.

## How things were verified

- **Unit tests (43, passing):** ballistics, weapon and loadout data, injuries, flight model calibration and handling, take-off, stall, crash, AI pursuit, tank drive, armour penetration, ricochet, damage, mission logic and terrain layout. Run `npm test`.
- **Typecheck and production build:** both pass.
- **In the browser (Claude's built-in browser pane):**
  - Main menu, briefing, deployment and the HUD all render.
  - Infantry: AI on both sides fights, with real kills.
  - Tank: a scripted gunnery test from 400 m. The 7TP knocked out a Panzer II in one shot and a Panzer III in two. Kills were credited to the player.
  - Aircraft: the P.11c flew with an air start, the AI formation flew, and the instruments read correctly.
- **Not verified:**
  - A full mission played through to the victory/defeat screen.
  - Frame rate in a foreground browser window (the test pane ran in the background, where it is throttled).
  - Pointer lock and mouse feel with a real mouse.

## Completed (milestone 1)

| Area | What exists |
|---|---|
| Main menu | PLAY, AIRCRAFT, INFANTRY, TANKS, MULTIPLAYER (status page), MISSIONS, VEHICLES (data tables), SETTINGS, PROFILE (local), over a live 3D view of Westerplatte |
| Flow | Briefing (typewritten order with generated map, faction choice) → deployment (class / tank / aircraft) → battle → respawn → victory/defeat screen; pause menu with controls help |
| Infantry | First person and optional third person, sprint, crouch, jump, ADS, bolt cycling, reloading, recoil, weapon sway and bob, 7 classes × 2 factions, 18 small arms and machine guns, wounds by body zone, bleeding, bandages, medic treatment, engineer repairs, suppression |
| Ballistics | Drag (G7-like curve, Mach-dependent) and gravity for every projectile, zeroed sights, penetration through wood, brick, sandbags, concrete and flesh, ricochets off the ground, explosions with splash damage that cover blocks |
| Aircraft | 6-DOF flight model. Lift, stall and post-stall, induced and parasite drag, propeller thrust vs. speed, power vs. altitude, flaps, gear, slats, dive brakes, landing-gear contact physics, crashes, G-limits, engine temperature, fuel burn, damage per zone, fire. Fixed guns harmonised to converge, bombs, AI rear gunners. Cockpit, chase, free and gunner cameras. Instruments. 9 types: P.11c, P.7a, PZL.23B Karaś, PZL.37B Łoś, Bf 109 E-1, Bf 110 C, Ju 87 B-1, He 111 P-2, Do 17 Z |
| Tanks | Power-limited track drive with slope and terrain resistance, terrain following, turret traverse and gun elevation limits, AP/HE, automatic 2 cm clip, coaxial MG. Plate armour with impact angle, slope, normalisation, overmatch and ricochet. Module and crew damage, ammunition detonation, fire, immobilisation. Third-person, gunner, driver and commander views. 6 types: 7TP, Vickers E, TKS, Panzer I, II, III |
| AI | Infantry: line-of-sight perception, target choice, A* pathfinding, cover selection against the threat, leap-frogging advance, bounding fire, suppression response, bandaging, medics, no firing through friends. Tanks: target choice, AP vs HE by target, stop-to-fire, hull angling. Pilots: lead pursuit, break-off, escort formation, level bombing with release-point calculation, take-off run |
| Maps | **Westerplatte** (depot, guardhouses with real firing slits, barracks, power plant, fort, brick wall with railway gate, railway, trenches, wire, forest, the canal, the Nowy Port quay and the *Schleswig-Holstein*, which bombards the peninsula). **Bzura** (river, bridge, village, church, manor, fields). **Polish countryside** (16 × 16 km of farmland, villages, river, grass airfield, target town and bridge) |
| Missions | Sequential capture zones, tickets, time limits, destroy/escort objectives |
| Sound | Fully procedural: gunshots by weapon type (delayed and muffled with distance), explosions, impacts, near-miss cracks, aircraft and tank engines, wind and distant artillery |
| Settings | Sensitivity, invert Y, FOV, volume, realism preset (Arcade / Realistic / Simulator), graphics quality, FPS counter |

## Incomplete / not started

- **Multiplayer and accounts: not implemented.** The MULTIPLAYER screen says so. See `docs/ARCHITECTURE.md` for the plan (Node.js authoritative server over WebSocket, PostgreSQL accounts, WebRTC voice).
- **Human multi-crew:** a single player can switch between pilot and rear gunner (`C`); several humans in one vehicle needs multiplayer first.
- **Maps not built yet:** Warsaw 1939, Kampinos Forest, German airfield.
- **Missions:** only 3 so far. The objective system supports capture, destroy and protect; convoy escort and other mission types still need writing.
- **AI pilots:** no landing and no return-to-base logic. No dive-bombing profile for the Ju 87; it level-bombs.
- **Infantry:** no prone stance, grenades, leaning or melee. Engineers can't build fortifications. No AT rifle bipod.
- **Animation:** soldiers are low-poly box figures animated in code (walk, crouch, aim, fall). There are no skeletal animations.
- **Weather and day/night:** each mission has a fixed time of day and sun angle (dawn at Westerplatte), with no cycle and no rain.
- **Gamepad, key rebinding and translations** (the UI is English only).

## Known bugs and limitations

- Tanks drive through trees and posts; the trees don't fall. Soldiers are pushed out of tanks but can't be run over.
- In Realistic mode the tank gunner's sight range marks are decorative and not calibrated to each gun's trajectory. Arcade mode compensates for drop automatically.
- At Westerplatte, the German assault was tuned while watching but not played through to the end. The pacing may need more work: the attackers can stall at the wall.
- The ship bombardment is ambient: it deliberately avoids the player and hits whoever is nearby.
- Explosions don't create craters and buildings aren't destructible; bullets only penetrate.
- Performance is untested on a foreground window. The GPU load is about 1 million triangles per frame at Westerplatte; the next step is chunking the instanced trees for culling.

## Required assets (to replace placeholders)

All current art is generated in code and is clearly placeholder.

| Placeholder | Replace with |
|---|---|
| Box-figure soldiers | Rigged and animated Polish (wz. 36 uniform, wz. 31 helmet) and German (M36 field tunic, M35 helmet) models |
| Procedural aircraft (lathe fuselage + boxes) | Proper models of the 9 aircraft with cockpits and moving control surfaces |
| Procedural tanks | Models of the 6 tanks with road wheels, tracks and hatches |
| Coloured boxes for buildings | Westerplatte guardhouses and barracks from reference photos; Polish village houses; Warsaw tenements |
| Procedural synth sound | Recorded or licensed weapon, engine and ambience audio. REAPER (installed) can be used to edit it |
| Vertex-coloured terrain | Ground textures (grass, sand, mud, fields) |

Blender, already installed, can export glTF (`.glb`), which Three.js loads natively.

## Historical data

All performance and armour figures are approximate public-source values and should be reviewed by someone with access to primary sources. They are in `src/sim/flight.ts`, `src/sim/armor.ts`, `src/sim/infantry.ts` and `src/sim/ballistics.ts`. Aircraft drag is derived from each type's historical top speed, and the tests check that the Bf 109 E and P.11c reach those speeds within 6%. The Bzura tank line-up is a gameplay composition, not an order of battle.

## Next development tasks (suggested order)

1. Play-test all three missions to the end and tune AI pacing and balance; measure FPS in a normal browser window.
2. Performance: chunk tree instancing and build terrain LODs.
3. Infantry polish: prone stance, grenades, a German Stielhandgranate and Polish wz. 33 grenade, map overview (`M`).
4. Multiplayer prototype: a Node.js WebSocket server running `src/sim` authoritatively; two browsers on the same network.
5. New maps: Kampinos Forest (ambushes), Warsaw 1939 (urban), German airfield.
6. Aircraft: AI landing and return to base, Ju 87 dive attacks, ground-attack missions.
7. Accounts and profiles (PostgreSQL), then friends, parties and public servers.
8. Replace placeholder art and sound with real assets.
