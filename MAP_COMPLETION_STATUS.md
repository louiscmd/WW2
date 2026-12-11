# Map completion status

_Phase 1 audit: 28 November 2026, on the Windows PC (Blender 5.3, Chrome-based test browser).
Numbers below were measured by loading every Infantry Mode battle in the game, not read from the code._

Statuses: **Not Started** (no map), **Blockout** (terrain and placeholder shapes), **In Progress** (playable but below the
quality standard), **Playable** (meets the gameplay half of the standard, visuals still below), **Production Complete**
(passes the whole acceptance test at the end of this file, including a full play-through).

**Nothing is Production Complete yet.** No map passes the building standard, because the building kit itself does not
exist yet (see "Findings that affect every map").

## Summary

| # | Story Mode battle | Year | Infantry map | Status | Main blockers |
|---|---|---|---|---|---|
| 1 | Invasion of Poland | 1939 | The Railway Town (countryside map) | In Progress | No cover at all, no vehicles, German base 500 m out in open fields, solid-box houses |
| 1 | (Invasion of Poland) | 1939 | Warsaw Barricades (warsaw map) | In Progress | Solid-box tenements, barracks area unfinished, Polish main base 950 m from the first objective |
| 1 | (Invasion of Poland) | 1939 | Last Resistance (own Kock map since 28 Nov) | In Progress | First version of the Kock map built and loaded in game; buildings procedural until the kit cottages and barn exist; no kit church; not play-tested to the end |
| 2 | Battle of Westerplatte | 1939 | Westerplatte | In Progress | Best map, but houses are solid, no motor pools, Polish HQ 700 m of open ground from the gate |
| 3 | Battle of the Bzura | 1939 | Bzura: Across the River | In Progress | 26 buildings, no vehicles, Polish staging 990 m from the bridge with nothing on the way |
| 4 | Winter War | 1939 | none | Not Started | Needs Finnish and Soviet soldiers, weapons and vehicles first |
| 5 | Battle of France | 1940 | none | Not Started | French and British content |
| 6 | Dunkirk | 1940 | none | Not Started | French and British content |
| 7 | Battles of Narvik | 1940 | none | Not Started | Norwegian, French, British content; Polish Highland Brigade (1940 kit) |
| 8 | Battle of Britain (airfield defence) | 1940 | none | Not Started | British content, airfield set |
| 9 | Operation Barbarossa | 1941 | none | Not Started | Soviet content, 1941 German kit |
| 10 | Siege of Leningrad | 1941 | none | Not Started | Soviet content, winter city set |
| 11 | Battle of Moscow | 1941 | none | Not Started | Soviet content, winter forest set |
| 12 | Pearl Harbor (base defence) | 1941 | none | Not Started | US and Japanese content, naval base set |
| 13 | Battle of Stalingrad | 1942 | none | Not Started | Soviet content, ruined industrial city set |
| 14 | Second Battle of El Alamein | 1942 | none | Not Started | British, German (tropical), Italian content, desert set |
| 15 | Battle of Midway (atoll defence) | 1942 | none | Not Started | US and Japanese content, atoll set |
| 16 | Guadalcanal | 1942 | none | Not Started | US and Japanese content, jungle set |
| 17 | Battle of Kursk | 1943 | none | Not Started | Soviet content, steppe and field fortifications |
| 18 | Invasion of Sicily | 1943 | none | Not Started | US, British, Canadian, Italian, German content, Sicilian town set |
| 19 | Monte Cassino | 1944 | none | Not Started | US, British, French, Polish II Corps (British kit), German content, mountain ruins |
| 20 | D-Day | 1944 | none | Not Started | US, British, Canadian, German 1944 content, Normandy coast and bocage |
| 21 | Operation Bagration | 1944 | none | Not Started | Soviet and German 1944 content, Byelorussian forest and villages |
| 22 | Warsaw Uprising | 1944 | none (the 1939 Warsaw map is not the 1944 city) | Not Started | Home Army kit (mixed, captured German), ruined Warsaw set |
| 23 | Market Garden | 1944 | none | Not Started | British airborne, US airborne, Polish paratroopers, Dutch town and polder set |
| 24 | Battle of the Bulge | 1944 | none | Not Started | US and German 1944 winter content, Ardennes set |
| 25 | Battle of Berlin | 1945 | none | Not Started | Soviet, 1st Polish Army (Soviet-pattern kit), German 1945 content, city ruins |
| 26 | Iwo Jima | 1945 | none | Not Started | US Marines and Japanese content, volcanic island with bunkers and tunnels |
| 27 | Okinawa | 1945 | none | Not Started | US and Japanese content, Okinawan villages, ridges and tombs |

The battle library has 27 battles; 3 are playable now (Poland, Westerplatte, Bzura), covered by 5 Infantry Mode maps.
The other 24 also need nine nations' soldiers, weapons and vehicles, which do not exist yet: today only Polish and
German infantry, small arms, vehicles and tanks are in the game. **That is the real critical path for battles 4-27, more
than the terrain.**

## Measured audit of the existing Infantry Mode maps

"Gap" = metres along the line from a main base to the first objective with no building or cover point within about 30 m.
"Cost" = draw calls and triangles rendered from the first spawn, looking at the first objective (scene at full quality).

| Map | Buildings | Cover points | Vehicles at start | Main-base gap | Cost |
|---|---|---|---|---|---|
| Westerplatte | 26 | 377 | 5 | Polish HQ: 700 of 766 m. German base: 150 of 267 m | 1344 calls, 1.92 M tris |
| The Railway Town | 408 | **0** | **0** | Polish yard: 350 of 605 m. German fields: **425 of 504 m** | 1124 calls, 2.15 M tris |
| Bzura: Across the River | 26 | 57 | **0** | German village HQ: 200 of 523 m. Polish staging: 992 m to the bridge | 861 calls, 1.42 M tris |
| Warsaw Barricades | 710 | 715 | 4 | Polish centre: 0 of 952 m (dense, but 952 m is a long walk). German allotments: 0 of 335 m | 1550 calls, 1.75 M tris |
| Last Resistance | 26 | 57 | 4 | German north: **950 of 982 m**. Polish HQ: 200 of 533 m | 923 calls, 1.45 M tris |

Per spawn point (distance to the first objective, buildings within 60 m, cover points within 40 m, vehicles within 80 m):

- **Westerplatte:** pl_hq 766 m / 3 / 0 / 1; pl_barracks 570 / 1 / 20 / 0; pl_wart2 783 / 1 / 10 / 0; pl_fort 652 / 1 / 52 / 0; pl_wart4 287 / 1 / 11 / 0; pl_wart1 261 / 1 / 9 / 0; de_base 267 / 0 / 0 / 4; de_gate 56 / 0 / 20 / 0; de_wart1 224 / 1 / 32 / 0.
- **The Railway Town:** pl_yard 605 / 0 / 0 / 0; pl_church 244 / 8 / 0 / 0; pl_west 64 / 8 / 0 / 0; de_fields 504 / 0 / 0 / 0; de_west 95 / 2 / 0 / 0.
- **Bzura: Across the River:** pl_staging 992 / 0 / 0 / 0; pl_wood 528 / 0 / 0 / 0; pl_bridge 28 / 0 / 10 / 0; de_village 523 / 0 / 0 / 0; de_manor 442 / 1 / 0 / 0.
- **Warsaw Barricades:** pl_city 952 / 8 / 0 / 2; pl_depot 757 / 8 / 3 / 0; pl_square 472 / 3 / 5 / 0; pl_barricade 40 / 9 / 2 / 0; de_west 335 / 2 / 0 / 2; de_barricade 50 / 8 / 2 / 0; de_square 361 / 8 / 2 / 0.
- **Last Resistance:** pl_hq 533 / 0 / 0 / 2; pl_village 277 / 9 / 0 / 0; pl_manor 468 / 1 / 0 / 0; pl_bridge 43 / 0 / 10 / 0; de_north 982 / 0 / 0 / 2; de_wood 520 / 0 / 0 / 0; de_bridge 81 / 0 / 0 / 0.

No spawn point on any map has a motor pool in Infantry Mode (`vehicles` on a spawn); the transport choice on the deploy
screen is the only way to get a vehicle, and it is not offered at forward spawns for anything but bicycles and motorcycles.

## Findings that affect every map

1. **Buildings are solid boxes.** `Builder.house` and `Builder.tenement` are one collision box each with flat dark quads for
   windows and doors: no interiors, no doors, no window openings, no stairs, no upper floors, no thickness to the walls.
   Only Westerplatte's concrete blockhouses are hollow. This is the main reason maps read as placeholders. It cannot be fixed
   map by map: it needs a modular building kit (Blender-modelled walls with real openings, floors, stairs, roofs, damage
   variants), with collision and navigation that understand interiors and floors.
2. **No damage states.** Ruins are separate static models; nothing changes when a building is shelled.
3. **One house shape everywhere.** The same gabled box (and the same tenement) is used in villages, towns and Warsaw.
4. **No weather.** Every map has a fixed atmosphere preset (sun, fog density). No rain, snow, wet surfaces, wind, dust or
   cloud changes; snow maps (Winter War, Moscow, Bulge, Leningrad) need a snow terrain and weather system first.
5. **Infantry:** no prone stance or crawling, no stairs, no doors to open. Vaulting and climbing exist.
6. **Vehicles leave no tracks** (no track or tyre marks, no mud or snow deformation).
7. **Performance:** 860-1550 draw calls and 1.4-2.1 million triangles per view on every map, before any detail is added.
   A browser game should stay under about 500 calls and 1 million triangles for steady frame rates on mid-range PCs.
   Every new asset needs LODs and instancing; the existing merged-bucket approach does not cull per building.
   Frame rate on this PC is still unmeasured in a visible browser window (the test pane is throttled in the background).
8. **Historical accuracy problems already in the game:** Last Resistance (Kock, 2-5 October 1939) is played on the Bzura
   map; the Railway Town and the countryside are generic, not a named place.

## Quality standard (Phase 2)

Every Infantry Mode map has to meet all of these before it can be called Production Complete. Westerplatte is the
reference for fortifications and historical identity; it does not yet meet the building, spawn or vehicle rules.

**Spawns.** Every spawn sits inside something with a reason to be there (barracks yard, farm, trench line, depot, ruined
block, forest camp), with at least 3 structures and 10 cover points within 60 m. Main bases are at most 350 m from the
first objective they feed, forward spawns at most 150 m. No stretch longer than 100 m on the direct route without
buildings, cover, a hedge, a ditch or a tree line within 30 m.

**Transport.** Every main base and staging area has a motor pool of 3-6 parked, enterable vehicles of the right nation and
year, parked off the spawn area on hard standing, not overlapping anything; forward spawns get light vehicles where the
terrain allows. Every vehicle has working seats, driving and collision.

**Buildings.** Built from the building kit for the region and period. Real window and door openings, wall thickness, roof
structure, chimneys, eaves. Buildings that matter to an objective are enterable, with at least the ground floor furnished
and, for two-storey buildings, stairs and firing positions upstairs. Each map uses at least 4 distinct building types, and
no identical building is visible twice from one spot. Collision and navigation match the visible geometry.

**Routes and cover.** At least 3 routes between consecutive objectives (an exposed fast one, a covered one, a flank). Cover
is placed where soldiers would put it: fortifications face the approach they defend, rubble and wrecks follow the fighting.

**Environment.** Terrain transitions through scrub, hedges, field edges and tracks; no straight forest walls next to
towns. Roads connect to something at both ends. Props only where they tell part of the story.

**History.** A reference sheet per map (in this file): place, date, season, units, architecture, vegetation, vehicles and
weapons, with sources. Nothing on the map that was not there in that place and year.

**Performance.** At full quality, under 700 draw calls and 1.5 M triangles from any spawn, with LODs on every building and
vehicle. Measured with the in-game FPS counter in a visible window.

**Acceptance test.** The whole playable area walked; every spawn used; every route travelled on foot and by vehicle; every
enterable building entered; AI watched attacking and defending each objective; one full match played to the debrief.

## Production order

1. **Building kit, Poland 1939** (Blender): Polish village cottage (wood and brick), manor house, small-town house,
   Warsaw tenement (kamienica) with courtyard gateway, barracks block, railway station, church, barn and outbuildings,
   with interior, damaged and ruined variants; new collision and navigation for floors and stairs.
2. **Warsaw Barricades** rebuilt with the kit (barracks, streets, courtyards, routes), then **The Railway Town**,
   **Bzura**, **Westerplatte** (polish pass), and **Last Resistance** moved to its own map of Kock.
3. Nation packs (soldiers, weapons, vehicles, tanks) in the order the battles need them: Finland and the Soviet Union
   (Winter War), then France and Britain (1940), and so on.
4. Battles 4-27 in historical order, each finished before the next starts.


## Work log, 11 December 2026 (not yet committed)

- **D-Day part 4, Omaha Beach (`omaha`, `battle-omaha`):** the beach map and battle; reference sheet below. Review
  fixes: AI squads no longer halt or stay behind as cover anywhere on the open beach up to the foot of the sea wall
  (new optional `TerrainDef.openBeach`), and there they run (sprint while firing) and leave obstacle cover after
  2-4.5 s whatever the fire (src/ai/soldierAI.ts); two AI-vs-AI runs: US won at 7.8 and 8.5 min (sea wall about
  2.5 min, draw about 4-4.5 min); the sea wall zone moved onto the promenade so the Germans hold it from
  behind the wall; Cota's quotes corrected and the radio lines spaced out; mines tested along the path walked;
  villas, farms and the church get the kit's grey stone texture and grey shingle roofs (`BuildingVariant.swap`), darker weathered concrete, thicker darker beach
  obstacles, more burnt grass on the bluffs; D-Day card marks UK and Canada as coming soon. Parts 5 (landing
  craft) and 6 (Shermans, DD tanks) next.

## Work log, 7-8 December 2026 (not yet committed)

- **Tank health (f19b3ed, pushed):** health bars over tanks and a condition panel for the player's tank; ball rounds
  barely scratch armour (vision blocks, exposed commanders), hand grenades on the engine deck or under a track hurt.
- **New maps:** Jordanów (`jordanow`), Mława (`mlawa`), Tomaszów Lubelski (`tomaszow`): wired into MapId, TERRAINS,
  the map builder switch, Battle Mode, Story Mode cards, events and air support; horses on Mława and Tomaszów (not on
  Jordanów: the 10th Cavalry Brigade was motorised). Reference sheets below. Open: multiplayer sync of tank damage
  for remote puppets, vision blocks and hatch state (src/net/netSync.ts); the player's own hatch (`playerHatch`).

## Work log, 29-30 November 2026 (all pushed to main)

- **Done and live:** bodies stay for the whole battle; picking up enemy weapons and ammunition; bullet holes in
  buildings and objects; blood and hit effects; game opens windowed, F10 toggles fullscreen; friends' nicknames in
  multiplayer (also in vehicles and tanks).
- **a8909a8:** TKS ckm wz. 25 (470 rpm); anti-tank rifle eye relief; HUD label overlap avoidance; AI soldiers scavenge
  ammunition; anti-tank grenade bundles (geballte Ladung, wiazka wz. 33: models, throw, AI use); multiplayer tank
  control handed over the network; performance pass (draw calls -25 to -48 %, Warsaw 1625 -> 1077; triangles -10 to
  -44 %; checkAll passes on all 5 battles). F10 fullscreen confirmed working by the owner in Chrome (30 Nov).
- **c4cda61:** Germans firing into the sky at the Bzura bridge fixed (they targeted an empty parked motorcycle; empty
  vehicles are no longer threats, aim pitch clamped to the target, suppressive fire at body height). AI randomised per
  battle, side, squad and soldier (src/ai/personality.ts): skill, courage, reaction, approaches (direct, flanks, wait,
  base of fire), cover choice, timing; stalled squads assault anyway. Barrages and air raids aim at the fighting with
  ranging rounds, elliptical scatter, bomb sticks and jittered timing (src/game/fireplan.ts).
- **65096b2:** Westerplatte ship shelling and campaign Stuka raids also go through the random fire plan.
- **8cf7210:** bundles shown in first person (hand items no longer off-screen for the anti-tank class); HUD names the
  bundles; German anti-tank kit trimmed to the carry limit; a lent AI tank goes back to its AI crew when handed back.
- **Not verified yet:** tank hand-back with two real players; a full timed Bzura crossing
  (slower now that the Germans fire back); AI and fire-plan checks were AI-only games.
- **6595493 (reaction physics, part 2):** crewed heavy MGs (ckm wz. 30, ckm wz. 08, MG 34 on Lafette 34) and AA guns
  (Bofors wz. 36, Flak 30) with Blender models, usable by the player (F) and crewed by the AI; nests and AA sited by
  fields of fire on all 5 maps (31 guns); Ju 87 dive bombers with siren and level bombers attack infantry at random
  times, react to flak and can be shot down; PZL.23 Karas raids sometimes; new PBR finishes on the anti-tank rifles;
  bullet holes 86 % -> 98.7 % visible. 191 tests; checkAll passes on all 5 battles.
- **Open after part 2:** opposing MG 34s kill Polish gun crews within ~2 s at 170-300 m (balance/AI accuracy); metal
  looks too pale against a low sun (new roughness values); AA crews see little in mist (by design); AA fuse not sent
  in multiplayer (remote shells vanish instead of bursting); multiplayer gun sync and sounds not tested; old AAGun kept
  for the air map only.
- **726f5bb:** Bzura bridge crossable: deep-water checks use the surface underfoot (soldiers, vehicles, tanks, nav);
  earth ramps at both ends.
- **5ece314:** gun crew balance (range-scaled laying error walked in per burst, chest aim, spotting delay, assistant
  takes over, re-manning up to 150 m) and metal shine (rougher finishes, capped sky reflections). Still open: prone
  MG 34 crews lose men to head hits (pose/hitbox in soldier.ts); PzB 38 keeps a slight warm sheen toward a low sun;
  environment map still contains the sun disc (world.ts).
- **daed3b0 (physics part 3a):** ragdoll with human joint limits (src/entities/jointLimits.ts), swing-twist clamps,
  segment masses, fading tone, damping, self-contact limits (38 in-game deaths: no limit broken at rest, no legs to the
  head). Tank HE breaches walls (src/world/breach.ts: hole sized by charge, collider opening, burst inside, room
  confinement), windows shatter and stay broken, furniture smashed, goods spilled; AP punches a small hole. Open: nav
  does not path through breaches; shadows show solid walls; no damage on far LOD; breaches/glass not synced online;
  shells hitting a spot with a stove or cross wall right behind burst outside; grenades in closed rooms are now deadlier.
- **ccb7d88:** Panzer IV Ausf. C (tools/blender/tanks/pz4c.py, spec 'pz4c'); 7.5 cm HE opens ~2.6 m in brick; artillery
  and bombs breach buildings through src/world/breach.ts. Not checked: men killed inside by Pz IV HE (test soldiers
  snapped back), Railway Town shots, driving it by keyboard; breaches from artillery/bombs not synced online; a door
  frame can hang in a breach.
- **fd678dd:** infantry-mode tank spawns (src/game/tankDeploy.ts: side's tanks, 5 s cooldown, 2 per player, cleanup);
  bigger What's new button; rule: every update gets a src/ui/news.ts entry. Not checked: two players, Last Resistance.
- **Still open from reaction physics:** roof tiles, debris and rubble, objects with weight, plaster chips (after 5 Dec).

- **4 Dec (not committed):** Mokra, 1 September 1939: map `mokra` (terrain, Polish building kit) and battle
  `battle-mokra` (Wołyńska Cavalry Brigade vs 4th Panzer Division; extra tanks Pz I, 2x Pz II, Pz IV vs 2 TKS; scripted
  artillery, Stukas, horse artillery, armoured train Śmiały); Story Mode card "Battle of Mokra" with a Play button
  (BattleDef `battles`); What's new entry.
- **4 Dec (not committed):** Wizna, 7-10 September 1939: battle `battle-wizna` on map `wizna` (Raginis' ~720 men vs
  XIX Army Corps; zones bridgehead, bunker line, Góra Strękowa; extra tanks Pz I, II, III, IV, none for Poland;
  tickets PL 200 / DE 220; scripted Polish fire on the crossing and marsh, German artillery and Stukas on the bunkers,
  pontoon report, Raginis' last order); Story Mode card "Battle of Wizna"; What's new entry.

## Left open when the 29 Nov workflow stopped at the weekly usage cap

Its final in-game check found 9 problems; a fix pass was running and may have fixed some of them, but was not
re-checked:
1. The anti-tank rifles (kb ppanc wz. 35, PzB) and the ckm wz. 30 have no authored 3D model.
2. Engine sound start throws an audio timing error (src/core/audio.ts engineStart).
3. After the player dies the camera sits inside his own body for about half a second.
4. Frame cost above the project's budget on some maps (draw calls, triangles).
5. Tanks get stopped dead by small sandbag piles.
6. The German tank sight's reticle triangles are drawn too small to read.
7. A minor iron-sight detail (alignment itself is exact).
8. The intact station and the damaged manor are not used on any map; Warsaw uses few building types.
9. One Panzer III turret mesh has inward-facing faces.
Also not finished: the kamienica, barracks, manor and station fixes; the TKS fix did not report back.

Re-checked in the game on 29 Nov (verification pass and its fix pass):
- 1: the kb ppanc wz. 35 and PzB 38 have models in first person and on AI soldiers. The ckm wz. 30 has no model on
  purpose: no infantry carries it in the game (it is only the 7TP and Vickers E coaxial gun), so its model belongs to
  the later crewed heavy MG step. The TKS now has its real gun, the ckm wz. 25 Hotchkiss (470 rounds a minute).
  Anti-tank rifle views: eye further back (wz. 35 0.5 m, PzB 38 0.34 m), carried lower at the hip.
- 2: checked with a running audio context: tank engine, vehicle engine started and stopped six times with I, and
  engineStart called directly at 0-1200 m; no errors. (Tanks have no engine on/off key; only wheeled vehicles do.)
- 3, 5, 6, 7: fixed and passed in the game. 9: the Panzer III is clean; the pz2c LOD1 hull has 24 back-face ray hits out
  of 83,518 (0.03 %) from overlapping parts, nothing hollow; left as is.
- Third-person tank camera now pulls in before walls, trunks and tree crowns.
- Still open: 4 (frame cost); 8: pl_station_damaged and the intact pl_manor are used on no map (Bzura uses the damaged
  manor, Railway Town the intact station), and Warsaw uses few building types (the Warsaw redesign step).

## Next step: D-Day, Omaha Beach (owner, 29 Nov; starts after the weekly usage reset on 5 Dec)

Americans against Germans on 6 June 1944, with ships. Built in parts, each pushed when done:
1. **Engine: more than two sides** (USA as a side: AI, spawns, HUD, scoring, multiplayer).
2. **US soldiers in Blender** (1944 HBT/wool uniform, M1 helmet with net, assault jacket and webbing, life belt) and
   **German 1944 soldiers** (M43 uniform, M42 helmet), through the existing soldier pipeline.
3. **Weapons:** M1 Garand, M1 carbine, Thompson, BAR, M1919, bazooka, grenades; MG 42, Kar98k, MP 40, StG 44 where
   historically present, Panzerfaust.
4. **The map:** a sector of Omaha Beach (e.g. Dog Green / Easy Red): the sea and surf, the tidal flat with beach
   obstacles (Czech hedgehogs, Element C, log ramps with mines), the shingle bank, the sea wall, the bluffs with
   draws (exits), German resistance nests (Widerstandsnester) with bunkers, casemates, trenches, MG and mortar pits,
   the villages behind (Vierville / Colleville), hedgerows inland.
5. **Ships and landing craft:** LCVPs (Higgins boats) carrying the American spawns to the shore with ramps dropping,
   LCTs, destroyers and battleships offshore firing on the bluffs, DD Sherman tanks.
6. **Vehicles:** Sherman (incl. DD), halftrack, jeep; German side: guns in casemates, possibly a Pz IV.
Then the friends' nicknames (small step).

## Done 29 Nov: friends' nicknames in multiplayer

Nickname above every teammate in an online battle, visible at any distance (scaled, with the distance; pinned to the
screen edge pointing the way when off-screen or behind cover), friends marked by name on the tactical map (M); own side
only. Done directly and tested with two game windows in one room; about 20-30 minutes.

## Later step: realistic reaction physics (owner, 29 Nov; NOT part of the running workflow)

Includes the battle debris step below, plus:
- **Dynamic debris:** explosions and fire knock tiles, brick and plaster off buildings with physics; debris pieces
  placed in the maps (see below).
- **Blood and bullet impacts on people:** hit effects at the wound, blood on uniforms and on the ground where men fall
  (restrained, not gore), reactions to hits.
- **Bullet holes in buildings and objects:** impact decals that match the material (plaster chips showing brick, wood
  splinters, metal sparks and dents, broken glass), staying on the walls.
- **Heavy machine guns on both sides** (owner's reference: Polish ckm on a tripod): Polish ckm wz. 30 (Browning) and
  ckm wz. 08 (Maxim), German MG 34 on the Lafette 34 tripod; crewed AI positions and usable by the player.
- **Pick up enemy weapons** (and ammunition) from the fallen.
- **Bodies stay for the whole battle** (no despawning).
- **Bombers attacking infantry and anti-aircraft defence:** dive bombers (Ju 87) and bombers hitting positions in the
  infantry battles, and AA guns to fight them (Polish 40 mm Bofors wz. 36, German 2 cm Flak 30), crewed or usable.
- **Anti-tank soldier:** better textures for the anti-tank rifle (Polish kb ppanc wz. 35) and the anti-tank class, and
  an anti-tank grenade for that class (period-correct: bundled grenades, the German geballte Ladung of stick-grenade
  heads, and the Polish equivalent of bundled grenades).

### Reaction physics, part 3 (owner, 30 Nov; estimate given before starting, waits for his go)
- **Buildings break:** roof tiles knocked off by fire; windows shatter (glass falls, the opening stays); debris and
  rubble pieces on the maps.
- **Tank shells inside buildings:** an HE shell makes a large hole in the wall and bursts inside like a real shell:
  blast and fragments kill the men in the room (e.g. an enemy hidden in a Warsaw cafe behind a window), the interior
  is wrecked, shelf goods are thrown about, some boxes stay lying on the floor.
- **Objects have weight:** crates, boxes, furniture and loose objects are physics bodies with mass; bullets and blasts
  push, topple or throw them; nothing loose is fixed to the map.
- **Realistic ragdoll:** human joint limits (knee and elbow hinges, hip and shoulder cones, spine and neck within real
  range), muscle stiffness and damping, settling into natural lying poses; random but believable, never legs curled
  to the head or gymnastics.
- **Plaster chips (lowest priority, only with spare budget):** shots knock plaster off walls to show brick, not just
  holes.

## Later step: Maus and tank spawns in infantry mode (owner, 30 Nov)
- **Panzer VIII Maus** in grey paint, added on purpose although not historical for 1939 (a 1944 prototype that never
  fought): ~188 t, 12.8 cm KwK 44 L/55 with a coaxial 7.5 cm KwK 44 L/36.5, up to 200-240 mm armour, ~20 km/h. Owner's
  references: a brick model and the Kubinka museum vehicle. Its HE should blow very large holes in buildings.
- **Spawn in a tank in infantry mode:** DONE 30 Nov (fd678dd).

## Later step: realistic motorcycle riding (owner, 30 Nov)
- When the player gets on a motorcycle, both the rider and the bike switch to different (simpler) graphics. Keep the
  same detailed bike and soldier models while riding; seat the rider properly (hands on the bars, feet on the pegs,
  sidecar passenger seated), lean into turns, and make the handling more realistic.

## Later step: player experience (owner, 30 Nov; after the realism and physics work, which comes first)
**Done 30 Nov (93b0882), without coins or items:** SHOP tab with "Coming soon"; loading screen (index.html, src/ui/loader.ts)
at startup and before battles; "Last updated" stamp from the build (vite.config.ts, src/ui/buildInfo.ts); What's new
posters (src/ui/news.ts: add an entry at the top with a new id; it pops up once). Still to do: coins and shop items.
- **Coins and shop:** coins earned in battle (e.g. 10 per kill), a shop with a section per country (Poland, Germany,
  later the USA and the other nations) selling uniform and kit items for the player's own soldier. The player starts in
  the standard outfit the AI wears; bought items make him stand out (AI soldiers keep the standard kit). Build the
  system first (earning, prices, owned items saved with the profile, equipping in Customization); the many Blender items
  come step by step later.
- **Loading screen:** a proper designed loading screen while the game loads.
- **"Last updated" stamp:** the date and time of the latest update in a corner of the menu (from the build).
- **"What's new" pop-ups:** a poster in the menu for big updates (e.g. a new map) with a Play button that starts it.

## Later step: named soldiers, squads and command (owner, 29 Nov; NOT part of the running workflow)

- Every AI soldier has a name and rank shown in the game (names already exist in the kill feed), organised in real
  squads (sekcja / Gruppe) with a squad leader, not a crowd of individuals: squads move and fight together.
- The player is the top commander: a command tab in the HUD and the tactical map (M) to select squads and point where
  they go (move, attack, defend, hold), with squad status (men, ammunition, casualties).

## Later step: battle debris (moved out of the 28-29 Nov work by the owner)

- **Debris pieces** exist in the kit but are not placed in any map: debris_rubble, debris_roof_tiles, debris_timber,
  debris_wall_chunk (tools/blender/props/debris.py).
- **Falling roof debris** (explosions knock tiles and brick off nearby houses, src/world/buildingDamage.ts and
  src/entities/debris.ts) was built by an agent but **not independently reviewed or verified**.
- To do: review and fix the falling debris, place the debris pieces in the maps (fallen tiles under damaged eaves,
  rubble in streets as cover, timber by burnt houses), verify performance.

## Next step: redesign maps like a real game (owner's feedback, 28 Nov)

The owner's verdict on Warsaw: one tenement model copied in identical rows on a regular grid; it looks like "the
backrooms", not a WW2 city. Every map from now on is designed the way a professional level designer would, and maps are
added one at a time:
1. **Layout first:** a real or plausible street plan for the place (Wola/Ochota: the avenue, irregular blocks of
   different sizes, side streets at angles, courtyards, open lots, a market, a church, factories, the barracks
   compound), with sight lines, flanks and cover planned for the fight, not filled in by a loop.
2. **Variety:** several building types and many variants of each (tenements of 2-5 storeys and different widths,
   facades, plaster colours, shop signs, corner buildings, older low houses, workshops, a factory, a school, the
   barracks), plus damaged variants; no two neighbours identical.
3. **Life and history:** street furniture, trams, barricades where they really were, signs in Polish, landmarks.
4. **Review for repetition:** street-level and aerial screenshots checked for clones and grid patterns before the map
   counts as done.
First map to redo this way: **Warsaw Barricades**, including the Polish barracks compound.

## Historical reference sheets

Written before the environments are finalised (quality standard: "nothing on the map that was not there in that place
and year"). Sources are standard histories of the September Campaign (e.g. the Polish official history *Polskie Sily
Zbrojne w drugiej wojnie swiatowej*, vol. I; Steven Zaloga, *Poland 1939*), period photographs of the places, and the
Westerplatte museum's site plans.

### Westerplatte (1-7 September 1939)
- **Place:** the Military Transit Depot (Wojskowa Skladnica Tranzytowa) on the Westerplatte peninsula at the mouth of
  the port canal, Free City of Danzig. Pine and mixed woods with clearings, sandy soil, the canal to the west with the
  Nowy Port quays opposite, the Baltic shore to the north and east, a brick wall with the railway gate on the land side.
- **Defenders:** about 210 Polish soldiers (Maj. Henryk Sucharski, Capt. Franciszek Dabrowski). Concrete guardhouses
  (wartownie), the reinforced-concrete barracks, the power station, field positions and trenches in the woods, the old
  Prussian fort ruins. Weapons: wz. 29 rifles, rkm wz. 28 and ckm wz. 30 machine guns, a 75 mm field gun wz. 02/26, two
  37 mm Bofors anti-tank guns, mortars. Transport: almost none (a lorry, bicycles).
- **Attackers:** the battleship *Schleswig-Holstein* (opened fire at 04:45-04:48 on 1 September), the Kriegsmarine's
  Marine-Stosstrupp-Kompanie, SS-Heimwehr Danzig and Danzig police; Ju 87 dive bombers on 2 September.
- **Season and light:** late summer, dawn attack, dry weather.
- **Known inaccuracies on the map:** the barracks is drawn as a pitched-roof two-storey block; the real one was a
  reinforced-concrete building. Building proportions are approximate.

### The Railway Town (Invasion of Poland, 1 September 1939)
- **Place:** fictional small market town near the western border (types found in Greater Poland and Silesia): a
  cobbled market square (rynek) with a brick church, one- and two-storey plastered houses with tiled roofs, a brick PKP
  station with a goods yard, strip fields (szachownica pol) round the town, roadside shrines, telegraph lines along the
  road. Harvest is in: golden stubble, ploughed strips, potatoes still in the ground.
- **Forces:** Polish infantry company of a border division against a German infantry battalion with light motor
  transport (Opel Blitz, BMW R 12 sidecar combinations, Horch staff cars) and Ju 87 support.
- **Season and light:** dawn, clear and dry (the famously dry September of 1939).

### Bzura: Across the River (9-22 September 1939)
- **Place:** fictional crossing of the Bzura in the flat river valley west of Warsaw: water meadows with willows on the
  drainage ditches, Mazovian villages of log or brick cottages with thatched or tiled roofs, a manor house (dwor) in its
  park, barns and haystacks.
- **Forces:** Polish Armies Poznan and Pomorze counter-attacking into the flank of the German 8th Army (30th Infantry
  Division); Polish armour on the Bzura was mostly TK/TKS tankettes and some 7TP and Vickers tanks.
- **Known inaccuracies:** the 7TP light tank battalions served mainly with Army Prusy; their presence at this crossing
  is plausible but not documented for this (fictional) place.

### Warsaw Barricades (8-28 September 1939)
- **Place:** fictional streets inspired by the western districts Wola and Ochota: perimeter blocks of four- and
  five-storey tenements (kamienice) with plastered eclectic facades, courtyards with their shrines, an avenue with tram
  tracks and overhead wires (red and cream trams), chestnut trees, cast-iron lamps, advertising columns, allotment
  gardens on the western edge, the railway embankment, a tram depot, an army garrison compound.
- **Forces:** Polish infantry and the city's defence battalions behind barricades of overturned trams, paving setts
  and steel obstacles, against the German 4th Panzer Division (attacks of 8-9 September beaten back with tank losses),
  then infantry divisions; heavy shelling and bombing of the western districts.

### Last Resistance (Kock, 2-5 October 1939)
- **Place (historical):** around Kock in the Lublin region: gently rolling loess upland cut by gullies, strip fields,
  street villages of timber cottages, brick churches on rises, forests. The fighting of 2-5 October went on round
  villages such as Serokomla, Wola Gułowska and Krasnówka. **Since 28 November the battle has its own map** (`kock`):
  a fictional street village modelled on them, not a reconstruction of one of them.
- **Village form used:** an ulicówka: cottages gable-end to the street with the door to the yard (south), the barn
  closing the yard at the back, sweep wells, woodpiles, orchards behind the barns, plots fenced from the road; a brick
  church on the rise with a walled churchyard and old limes, the parish cemetery beside it (wooden crosses, a few
  stone headstones, birches), wayside crosses at both ends of the village, a brick shrine at the church lane.
- **German armour removed (28 Nov):** the mission gave the Germans a Panzer II and a Panzer I. As far as I know the
  XIV Motorized Corps' divisions at Kock (13th and 29th Motorized) had no tank units of their own, only armoured cars
  in their reconnaissance battalions, which the game does not have yet. In the AI test the two tanks drove 270 m
  ahead of their infantry and killed 8 defenders in the first minute. Easy to put back (`extraTanks` in
  `src/game/campaign.ts`) if wanted.
- **Forces:** Independent Operational Group "Polesie" (Gen. Franciszek Kleeberg) against the German 13th and 29th
  Motorized Divisions; the last battle of the campaign.

### Mokra (1 September 1939)
- **Place:** Mokra (villages Mokra I, II and III) near Kłobuck, north of Częstochowa, on the 1939 border: flat to
  gently rolling farmland with strip fields, woods to the south, the Kłobuck-Działoszyn railway on a low embankment
  between Mokra III (north) and Mokra II (south) with a level crossing and a halt; a brook in front of Mokra III;
  street villages of timber and brick cottages, barns, the church of Mokra II. Map: `mokra` (Germans from the north).
- **Defenders:** the Wołyńska Cavalry Brigade (Col. Julian Filipowicz), fighting dismounted behind the embankment:
  37 mm Bofors wz. 36 anti-tank guns, Ur wz. 35 anti-tank rifles, ckm wz. 30, the 2nd Horse Artillery Battalion's
  75 mm guns, a TK/TKS armoured squadron, and the armoured train No. 53 "Śmiały" on the line.
- **Attackers:** the 4th Panzer Division (Panzer I, II, a few Panzer IV; motorised rifle regiment), with artillery and
  Ju 87 support. The brigade held all day and withdrew at night; the Germans lost dozens of tanks and armoured cars.
- **Battle:** `battle-mokra` (Battle Mode, either side): zones Mokra III farms, the level crossing and halt, Mokra II
  church; German artillery and Stukas on the embankment, Polish horse artillery on the attackers, Śmiały firing from
  the line to the east twice a battle (src/game/events.ts `mokraEvents`).
- **Season and light:** early morning, clear and dry.

### Wizna (7-10 September 1939)
- **Place:** Wizna on the Narew, north-east Poland: the river (Wizna road bridge blown), wet meadows and drainage
  ditches on the north bank, a low ridge south of the river with concrete bunkers; Góra Strękowa with the command
  bunker. Map: `wizna` (Germans from the north; WIZNA in src/sim/terrain.ts).
- **Defenders:** about 720 men under Capt. Władysław Raginis: ckm in the bunkers, a few guns and anti-tank rifles.
- **Attackers:** General Guderian's XIX Army Corps (10th Panzer Division, Panzer Division Kempf, motorised infantry),
  artillery and Ju 87s. They crossed the river and the marshes and reduced the bunkers one by one; Raginis died in the
  command bunker on Góra Strękowa on 10 September. "The Polish Thermopylae".
- **Battle:** `battle-wizna` (Battle Mode, either side): zones `bridgehead` (30,-105 r45), `bunker_line` (-90,110 r50),
  `gora` (Góra Strękowa r40); spawns de_base, de_fob, de_fob2, pl_base, pl_bunkers, pl_gora, pl_bank; script in
  src/game/events.ts `wiznaEvents`.
- **Season and light:** September morning, mostly overcast.

### Jordanów (1-2 September 1939)
- **Place:** Jordanów in the Beskid foothills on the Kraków-Chabówka road: the Wysoka heights south of the town
  (the pass on the road and the wooded Wysoka hill), strip fields and copses on the slopes, the Skawa west of the town,
  the Chabówka-Sucha railway with the station north of the market square. Map: `jordanow` (Germans from the south).
- **Defenders:** Col. Stanisław Maczek's 10th Cavalry Brigade, the army's only motorised brigade ("Black Brigade"):
  motorised rifles and dragoons, 37 mm Bofors wz. 36 anti-tank guns, ckm wz. 30, 75 mm guns, Vickers E and TKS tanks.
  No horses (motorised brigade).
- **Attackers:** the 2nd Panzer Division (Panzer I, II, IV) coming up from Slovakia, with artillery and Ju 87s. The
  brigade held the heights for two days before withdrawing; the town changed hands.
- **Battle:** `battle-jordanow` (Battle Mode, either side): zones `pass` (40,250 r45), `hill` (-250,40 r45), `town`
  (40,-410 r40); src/game/battles/jordanow.ts, src/sim/terrains/jordanow.ts, src/world/maps/jordanow.ts.
- **Season and light:** early morning, clear.

### Mława (1-3 September 1939)
- **Place:** the fortified position north of Mława, northern Mazovia: the Uniszki and Rzęgnowo hills with concrete
  bunkers, rows of rails driven into the ground and an anti-tank ditch in front, a brook and wet meadows to the north,
  Uniszki Zawadzkie farms as outposts, the town edge and station to the south. Map: `mlawa` (Germans from the north).
- **Defenders:** the 20th Infantry Division (Col. Wilhelm Liszka-Lawicz) with the Nowogródzka Cavalry Brigade on the
  flank: ckm in bunkers, 75 mm guns, anti-tank guns, a few TKS.
- **Attackers:** Panzer Division Kempf and the I Army Corps (3rd Army), Ju 87 and Do 17. The tank attacks of
  1 September broke on the rails and ditch; the line held three days until outflanked from the east.
- **Battle:** `battle-mlawa` (Battle Mode, either side): zones `outposts` (-40,-190 r45), `uniszki` (-70,95 r50),
  `redoubt` (160,370 r42); German pioneers can blow the roadblock (`openMlawaRoadblock`); src/game/battles/mlawa.ts.
- **Season and light:** dawn with mist that burns off.

### Tomaszów Lubelski (17-20 September 1939)
- **Place:** Tomaszów Lubelski in Roztocze: pine forest north of the town, open strip fields, a bare sandy hill north
  of the town, a wet meadow dip, wooden houses on five streets and a brick market square with the church to the east.
  Map: `tomaszow` (Poles attack from the north).
- **Attackers:** Armies Kraków and Lublin breaking south; Col. Stefan Rowecki's Warsaw Armoured-Motorised Brigade led
  with its 7TP tanks, the largest Polish tank battle of the campaign; short of fuel and ammunition.
- **Defenders:** German VII Corps and 4th Light / 27th Infantry Divisions holding the ring, with artillery and Ju 87s.
  The breakouts failed; Army Kraków capitulated on 20 September.
- **Battle:** `battle-tomaszow` (Battle Mode, either side; Poland attacks): zones `forest_edge` (-140,-385 r45), `hill`
  (40,-85 r50), `town` (70,300 r45); src/game/battles/tomaszow.ts.
- **Departures:** the real larch-wood church is shown with the kit's brick `pl_church`; the hill's anti-tank guns are
  MG 34 nests. No Polish aircraft (none left by 18 September).
- **Season and light:** overcast morning.

### Omaha Beach, Dog Green (6 June 1944)
- **Place:** Dog Green and Charlie sectors in front of the D-1 Vierville draw: a tidal flat about 300 m wide at low
  water with three obstacle belts (Element C / Belgian gates furthest out, log ramps and stakes with Teller mines,
  Czech hedgehogs), a shingle bank of round stones, the sea wall (masonry, timber further east) with the promenade
  and seaside villas, bluffs about 40 m high with burnt grass and scrub, the draw shut by a concrete anti-tank wall,
  Vierville and its church on the plateau, bocage inland. Map: `omaha` (sea to the north).
- **Attackers:** 116th Infantry (29th Division) with C Company, 2nd Ranger Battalion at Charlie; 16th Infantry
  (1st Division) at Easy Red further east (not on the map). Tide rising from low water at H-Hour 06:30.
- **Defenders:** 352nd and 716th Infantry Divisions in Widerstandsnester 70-73 (and 68 at Les Moulins): WN 72 at
  the draw mouth with an 88 mm casemate firing east along the beach in enfilade and a 50 mm casemate, Tobruks with
  MGs and tank turrets, mortar pits, wire, minefields on the bluffs.
- **Battle:** `battle-omaha` (Battle Mode, either side; the US attacks): zones `seawall` (on the promenade at
  x -170), `draw` (WN 72), `bluff` (WN 70); src/game/battles/omaha.ts.
- **Quotes:** "Rangers, lead the way" and "Gentlemen, we are being killed on the beaches..." are Brig. Gen. Norman
  Cota's; "two kinds of people..." was Col. George Taylor's (16th Infantry, Easy Red) and is not used here.
- **Departures:** compressed ground (Les Moulins about 850 m from D-1, not about 2 km); no Easy Red; the tide does
  not rise; no landing craft (part 5) or tanks (part 6), the US spawns in the shallows; MG 34 Lafette stands in for
  the MG 42 in the Tobruks; the 88 is scripted fire; kit buildings re-faced in the kit's grey stone with grey roofs for Norman stone.
- **Season and light:** low grey overcast, early morning, grey sea.

## Work log, 28 November 2026 (day)

- **The Railway Town rebuilt** (`src/world/maps/railwayTown.ts`): cobbled main street and market square with the church,
  a street north to the station and goods yard (warehouses, wagons, loading ramp, water tower), side lanes, gardens with
  fences and fruit trees; Polish defences at the west end (trench line, street barricade, wire, MG nests, foxholes);
  between the German farmstead and the town hedgerows, a sunken lane, a roadside shrine and abandoned refugee carts give
  covered routes; telegraph lines. Streets added to the terrain road network; the town's "urban" ground now covers only
  the built-up area, so strip fields show round it. Buildings come from the Blender kit when loaded (procedural
  fallback otherwise).
  - German assembly area moved from the open field (504 m, 425 m of empty ground) to a farmstead **192 m** from the
    first objective (50 m without cover). Polish base inside the goods yard. Parked, enterable motor pools at both bases.
  - Cover points on the map: **0 → 399**. Vehicles: **0 → 9**.
- **Bzura and Last Resistance:** Polish staging (and the German assembly area in Last Resistance) moved from 950 m out
  to a farm **342 m** north of the bridge; the German headquarters to a farmyard behind the village (**367 m**). Willow
  lines on the meadow ditches give covered routes; craters on the approaches; the village, barns and manor use the kit
  when loaded; parked motor pools for both sides.
- **Warsaw:** a real Polish garrison compound replaces the crate pile (two barracks blocks round a parade ground,
  perimeter wall with a guarded gate, guardhouse, stores, motor pool); tenements and avenue buildings use the kit
  kamienica, front to the street, when loaded; courtyards with shrines, pumps, sheds and trees; tram tracks and
  overhead wires, chestnut trees, cast-iron lamps, advertising columns, a kiosk; rubble in the western streets, craters
  on the avenue, abandoned carts, a burnt-out German tank in front of the barricade.
- **Westerplatte:** the garrison's bicycles and lorry parked at the headquarters (the quickest way to the gate, 750 m).
- **Terrain everywhere:** strip fields with a real September palette (stubble, ploughing, potato and beet rows, clover,
  grass balks between strips) instead of one washed-out beige.
- **Performance:** plain-colour map materials are batched by vertex colour (static map content: hundreds of batches →
  about 5); terrain chunks at least 512 m (Warsaw: about 4 times fewer terrain draw calls); distant soldiers baked to a
  single material. Draw calls from the first spawn: Westerplatte 1 344 → 891, Railway Town 1 124 → 893, Bzura 861 → 793,
  Warsaw 1 550 → 1 019, Last Resistance 923 → 817 (measured with more soldiers on screen than in the morning audit).

- **Last Resistance has its own map: Kock** (`src/world/maps/kock.ts`, terrain `kock` in `src/sim/terrain.ts`). It
  replaces the Bzura valley, which was the wrong landscape.
  - **North:** German assembly area at the forest edge (tents, field kitchen, fuel drums, mortar pits, map table,
    parked lorry, car and motorcycle). Two loess gullies (sunken lanes, about 5 m deep, brush on the rims, cover points
    along both walls) lead down toward the village.
  - **North farms:** three farms where the lane comes out, one burnt down. Polish machine-gun nest covering the gully
    mouth, six foxholes in an arc.
  - **Main line:** a trench across the north end of the village with a cart barricade on the road, wire and a
    flanking MG. Shell craters on the open slope and round the church.
  - **Village:** 25 plots along the street (four burnt down to the stove and chimney), a pond with willows, the shop,
    wayside crosses, a shrine and a telegraph line.
  - **Church:** the church on its rise inside a brick churchyard wall (cover points behind the north and west walls),
    the parish cemetery and the presbytery.
  - **South:** the Polish group headquarters on a farm (baggage-train carts, field kitchen, ammunition, orchard, parked
    lorries), and willows along the stream.
  - **Objectives:** North farms, then Church and churchyard, then Village. Spawns: German assembly area (279 m from the
    farms, mostly down the covered lane), a German forward spawn in the west gully, captured farms; Polish HQ (290 m
    from the village along the street), village street, behind the church, north farms. **834 cover points.**
  - Checked in game: loads for both sides, buildings face correctly, spawns and motor pools clear of buildings.
  - **AI play-test (full 15 minutes, simulation stepped at 30 Hz, the player idle at the German base):** the Germans
    came down the lane and took the North farms at about 4 min, then fought at the churchyard's north wall but did
    not take it; the Poles held the church and village to the time limit with 12 of 70 tickets left (Germans 81 of
    120). No soldiers stuck on the map. (The first run, with the two German tanks, was decided by the tanks.) Buildings are procedural until the kit cottage and barn models exist;
    the church is the procedural one (no kit church planned yet).

- **Map acceptance check** (`src/game/acceptance.ts`; in the browser `__game.checkAll()` or `__game.check()`): for
  every infantry battle, spawns and objectives on land and not inside walls, a walking route from every spawn to
  every objective (and that it reaches the objective), parked vehicles not inside anything or in the water, cover
  points not inside solid objects, at least 50 cover points; it also reports the walking distance from each main base
  to the first objective.
  - First run: Westerplatte, Bzura and Kock passed; the Railway Town had 41 cover points inside objects (a cover line
    drawn on the wrong side of the goods-yard ramp, fixed) and Warsaw 34 (doorway cover at row ends landing in the
    building round the block corner). `Builder.finish()` now drops cover points inside solid objects on every map.
  - **Now: all five battles pass** (Westerplatte 377 cover points, Railway Town 437, Bzura 196, Warsaw 713, Kock 833;
    every spawn has a walking route to every objective).
  - Walking distance from the main base to the first objective: Westerplatte German 269 m, Polish HQ 779 m (it has
    forward spawns at the guardhouses); Railway Town German 207 m, Polish yard 505 m; Bzura German village 388 m;
    Warsaw German 355 m, Polish city 992 m (the longest; defenders have spawns in the city blocks); Kock German 291 m.

## Work log, 28 November 2026 (afternoon)

- **Kit buildings now in every 1939 map** (all ten exist: town house, wooden and brick cottages, barn, kamienica,
  barracks, manor, station, church, Westerplatte guardhouse). Several are still being reviewed and revised by the
  workflow; the maps pick up each new export automatically.
- **Railway Town market square fixed:** the rows of houses round the square stood back to front (yards to the
  square) and the old church overlapped a house. The houses now front onto the square and the new brick church
  stands on its south side with the tower facing the square.
- **Church at Kock** (inside the walled churchyard, tower to the lane) and **guardhouses at Westerplatte** (Nos. 1-5:
  reinforced-concrete posts disguised as houses) placed from the kit, with the old procedural ones as fallback.
- **Spawns inside buildings (bug, fixed):** the Railway Town's church-square spawn ended up inside a new town house;
  five defenders spawned in its back rooms and could not get out (the 2 m navigation grid cannot route through 0.9 m
  inner doors). Warsaw had two more. Now every spawn is placed on open ground at battle start, soldiers are never
  scattered into a building, and the acceptance check fails any spawn inside or crowded by buildings.
- **Warsaw performance (bug, fixed):** with the kit kamienica in place the city carried 16.2 million triangles of
  buildings. Tenements now use levels of detail (`src/world/lod.ts`): the authored model is drawn with GPU instancing
  for buildings within 160 m of the camera, a light procedural stand-in beyond; each building swaps whole. Measured:
  about 1.2 million triangles near the city centre (50 tenements in full) plus 0.13 million for the stand-ins, page
  memory 397 MB to 227 MB. Not measured as frame rate (the PC was loaded by the asset agents).
- **AI play-tests:** Railway Town (12 min, before the time-limit change): the German assault now takes the west end at
  9.5 minutes (before the spawn fix it stalled outside it for the whole battle). The Battle Mode version now has 20
  minutes; the story mission keeps 12 (the player defends there).
- **Acceptance check** (`__game.checkAll()`): all five battles pass with all the kit buildings loaded.

## Tank asset status

| Tank | Model | Status |
|---|---|---|
| 7TP | Blender (`tools/blender/tanks/7tp.py`, kit `tank_lib.py`): riveted hull, raised engine deck, drum mantlet with 37 mm wz. 37 and coaxial MG, Vickers bogies with leaf springs, 103 instanced track links per side, 29.7k / 2.2k triangles | **In Progress: independent review says FIX.** Blocker: parts turned along the Y axis (gun barrel, MG sleeve, lamps, silencer) have inverted normals and the gun renders inside-out in the game. Major: front number plate half hidden by the glacis; the gun passes through the engine deck when the turret is reversed and depressed; a quarter of the triangles are on track belts the game never draws. The fix is queued in the workflow. |
| Vickers E (47 mm) | Blender, Vickers Type B turret, 47 mm, 29.8k triangles | Built and checked by its builder in renders and in game; **not yet independently reviewed**; probably has the same inverted-normal parts (same kit) |
| TKS tankette | Blender | Built and checked by its builder; not yet independently reviewed; same kit caveat |
| Panzer I Ausf. B | Blender | Built and checked by its builder; not yet independently reviewed; same kit caveat |
| Panzer II Ausf. C | Blender | Built and checked by its builder; not yet independently reviewed; same kit caveat |
| Panzer III Ausf. E | Blender | Built and checked by its builder; not yet independently reviewed; same kit caveat |

In the game (`src/entities/tank.ts`): the authored model replaces the boxes (turret and gun on their pivots, muzzle and MG
points from the model, camouflage applied to the paint material), wheels, sprockets and idlers turn with the distance the
hull actually moved (the sides differ when turning), track links run round the track path, low-detail meshes beyond 120 m.
The procedural model remains the fallback.

Physics and damage already model drive power, slopes, plate armour with angle, normalisation, overmatch and ricochet, module
and crew damage, ammunition detonation and fire (`src/sim/armor.ts`, unit-tested). Missing: suspension, track and wheel
loss as separate damage, visible damage on the model, track marks. The Blender pipeline (`tools/blender`, glTF export) works
on this PC: verified with Blender 5.3 by rebuilding the soldier.
