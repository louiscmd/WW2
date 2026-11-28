# Realism overhaul: upgrade status

Statuses: **Implemented** (works in game and is tested), **Partial** (some of it works, what is missing is listed),
**Not implemented**, **Needs assets** (works with placeholder art or sound), **Needs testing** (written but not verified in play).

How things are verified:
- Unit tests (`npm test`).
- Typecheck and production build.
- Running the game in a browser and checking with scripted inputs and screenshots.

A browser on a different machine (your Windows PC) has not been measured.

## Audit (start of the overhaul)

| Measurement (M4 Mac, 1536x1152 render) | Westerplatte | Air map |
|---|---|---|
| GPU time per frame | ~7 ms | ~3 ms |
| Draw calls | 764 (about 700 from separate particle sprites) | 356 |
| Triangles | 965k | 393k |
| Simulation (AI, physics, bullets) | 0.1 ms | below 0.5 ms |
| Water cost | negligible on M4; transparent full-screen plane with shadows on weaker GPUs | same |

Conclusions:
- Not CPU-bound.
- The likely lag sources on weaker machines were:
  - full resolution with no scaling;
  - the transparent water plane;
  - draw calls from particles;
  - no terrain or tree level of detail.

## Priority 1: performance, world, aircraft

| Feature | Status | Notes |
|---|---|---|
| Graphics presets Low / Medium / High / Ultra | Implemented | Resolution scale, shadow map size and range, terrain detail distance, tree distances, grass radius and density, particle budget. In Settings. |
| Particles in 2 instanced draw calls | Implemented | Replaced up to 700 sprites. |
| Opaque, cheaper water with wave normals | Implemented | No transparency, no shadow receiving; wave detail fades with distance. |
| Terrain streaming with 4 LOD levels | Implemented | Chunks of 64x64 cells, skirts hide seams, built within a time budget per frame. |
| Terrain material blending (8 ground types) | Implemented | Grass, Polish strip fields, forest floor, sand, dirt, mud, paved/urban, scorched. Rock on slopes. World-space noise, so nothing visibly tiles. |
| Horizon ring and haze | Implemented | The landscape continues to the horizon, with no square island. |
| Vegetation (pine, oak/linden, birch) | Implemented | Near/far detail, wind sway. Forest streaming on the air map. |
| Grass around the player | Implemented | Wind-animated, fades out; none on mown airfields. |
| Roads (asphalt, cobble, dirt) and railway beds | Implemented | Terrain-following ribbons. |
| Natural coastline, lakes, river valley | Implemented | Noisy shoreline at Westerplatte; Vistula-style valley with fish ponds on the air map. |
| 40 x 40 km air theatre | Implemented | 3 airfields, a town with station and bridge, 9 villages, fish ponds, rail line, AA sites, German supply column, foothills to the south. Loads in about 1.4 s. |
| Realistic-looking landscapes | Partial / Needs assets | Much less geometric than before, but still procedural low-poly art. Photo-real terrain needs texture and model assets. |
| Measured FPS on your Windows PC | Needs testing | Please try High, then Medium, and tell me what you get (Show FPS in Settings). |
| Aircraft runway start, cold engine, start-up (I) | Implemented | Verified in game: start-up, take-off roll, lift-off at the forward field. |
| AI scramble, take-off, return to base, landing | Implemented | Parked fighters scramble in sequence; aircraft return to base when out of ammo or fuel, or when damaged; bombers fly home after the drop. |
| Mission ends only after you land at base | Implemented | "Objectives complete - return to base and land". |
| Enemy markers by realism | Implemented | Arcade: all. Realistic: seen by you (about 3.5-6 km) or reported by ground observers. Simulation: none. Formations are grouped. |
| Navigation waypoint and edge arrow | Implemented | Intercept or escort target, then home airfield. Hidden in Simulation. |
| Radio messages | Implemented | Text: observation posts (Polish side), bomber leader (German side), ground crew, command. No voice. |
| Component damage | Implemented | Engine, propeller, oil, coolant (liquid-cooled engines only), fuel leak, fire, each wing, ailerons, elevator, rudder, tail, each gear leg, hydraulics, instruments, pilot injury. Each changes the physics. |
| Crash physics by component | Implemented | Gear collapse on hard landings, survivable belly landing with prop strike, wing-tip strike tears the wing off, tail strike, ditching (floats, then sinks), full break-up only at high energy. |
| Debris | Implemented | Wings, tail and nose separate with momentum, tumble, bounce and burn only if fuel was spilled. |
| Fire and explosions only when justified | Implemented | Fireball only if fuel aboard and enough energy; explosion only with bombs aboard; otherwise dust, sparks and smoke. |
| Tree and building collisions | Implemented | The part that hits matters: a wing tip loses the wing, a fuselage hit at speed breaks up. Flying into the forest canopy damages wings and prop. |
| Every aircraft tested separately | Implemented | 9 aircraft x (engine start + take-off + landing) in `tests/aircraft.test.ts`. |
| Anti-aircraft guns | Implemented | Polish 40 mm Bofors, German 2 cm Flak; lead and tracking error; destroyable. |

## Priority 2: spawns, interaction, crates, map, controls, vehicles

| Feature | Status | Notes |
|---|---|---|
| Multiple spawn points per map | Implemented | Westerplatte: 5 Polish, 3 German. Bzura: 3 Polish, 2 German (with vehicle lists). Air map: 3 airfields. Chosen on the deploy screen (list or map). |
| Spawn ownership | Implemented | Spawns tied to a zone open or close as the zone changes hands (verified: German "Railway gate breach" opened after the gate fell). Forward spawns are blocked while enemies are within 30 m. Some spawns only offer certain classes or vehicles. |
| Reusable F interaction system | Implemented | One prompt at a time, chosen by distance and where you look ("PRESS F – OPEN WEAPON CRATE"). Used by crates, tanks, aircraft; H for treating comrades and repairing vehicles. Unusable options show greyed with the reason. |
| Physical weapon crates | Implemented | Wooden chest with hinged lid, rope handles, stencilled Polish or German marking and an ammunition box, at spawn points. Solid (collides). Lid opens while in use. |
| Crate equipment screen | Implemented | Primary weapon, ammunition type, sidearm, grenade type and count, dressings, medical and repair kits, binoculars, carried weight. Only weapons of your side and class (for example Kar98k or MP 38 for a German squad leader). Taking equipment really replaces the soldier's weapons and items (verified in game and by unit test). |
| Inventory bar (bottom right) | Implemented | Six slots: primary, sidearm, grenades, dressings, medical or repair kit, binoculars, with counts. Number keys or the mouse wheel select; the item appears in the first-person view. |
| Grenades | Implemented | wz. 33 defensive, wz. 24 offensive, Stielhandgranate 24. Thrown with LMB (RMB+LMB short lob) or G, bounce, roll, fuse, blast or fragmentation radius. AI throws at enemies 10 to 32 m away, especially behind cover, and scatters from grenades landing nearby. |
| Binoculars | Implemented | 6x view with reticle; LMB spots the enemy in the centre, which then appears on the map for your side. |
| Tactical map (M) | Implemented | Drawn from the real terrain: relief shading, contours, water, forest, fields, buildings, paved roads, dirt tracks, railways. Grid squares, objectives with current owner, spawns, crates, friendly units, you. Wheel zoom, drag pan, legend, scale bar. Enemies by realism: all, only seen or reported (with fading last known positions), or none. Also on the deploy screen, where spawns can be clicked. |
| Ctrl crouch | Implemented | Toggle or hold (Settings). Smooth camera and hitbox transition. Standing up is refused under a low ceiling (verified). C also toggles unless rebound. |
| Ctrl+W in the browser | Partial | In fullscreen (default when playing) Chrome and Edge lock the keyboard, so Ctrl+W goes to the game. In a normal window browsers keep Ctrl+W; rebind crouch or use C. Not testable on your Windows PC from here. |
| Configurable key bindings | Implemented | Settings, Key bindings: every action for infantry, tank and aircraft; click and press a key or mouse button; conflicts inside a group are flagged; reset to defaults. The pause screen shows your keys. |
| Settings additions | Implemented | Ultra graphics, AI density (Low x0.6 to Ultra x2.4, applied to both sides), individual realism options (enemy/friendly markers, crosshair, flight assists, damage, tank auto-ranging), crouch mode, fullscreen. |
| Usable wheeled vehicles | Implemented / Needs assets | Polski Fiat 621 L truck, Polski Fiat 508/III Łazik, Sokół 1000 with sidecar, Opel Blitz, Horch 901, BMW R 12 with sidecar. Procedural low-poly models (wheels turn and steer, seated crew figures). |
| Vehicle driving | Implemented | Power, mass and drag per vehicle (each reaches its historical road speed, verified by test); slower on fields, forest and sand; braking; turning circle; sliding when too fast for a bend; reverse gear. Chase and seat cameras. Engine starts with the throttle or I. |
| Seats | Implemented | Driver and passenger seats (truck bed, sidecar, rear seats). F to get in or out (only below 3 m/s), number keys to change seat. |
| Fuel | Implemented | Tank size and consumption per vehicle; a holed tank leaks; out of fuel stops the engine. |
| Vehicle damage | Implemented | Engine, each tyre, fuel tank, body. Rifle bullets pass through the thin body and can hit the people inside (verified: driver wounded). Crashes damage the vehicle and occupants. Fire from fuel hits burns the vehicle out. Running over soldiers. |
| Vehicle repair | Implemented | Engineers repair engine, tyres, fuel leaks and body with a repair kit (H). |
| Motor pools | Implemented | Westerplatte: Polish truck at the depot, German trucks, car and motorcycle at the assembly area. Bzura: both bases. Air map: at all three airfields. |
| AI convoys | Implemented | Bzura: a German convoy (motorcycle and two trucks) drives up the east road to the village; a Polish truck column brings infantry to the forest edge. Drivers keep station, slow for bends, drive around obstacles, halt when ambushed, and the troops in the back dismount and fight (verified). Air map: the German supply column is now 12 real crewed vehicles that can be strafed. |
| Vehicle machine guns | Not implemented | Sidecar and truck MG positions are not crewed yet. |

## Priority 3: larger battles

| Feature | Status | Notes |
|---|---|---|
| Squads | Implemented | Up to six men with a leader, two fire teams and the MG. Contact reports are shared inside the squad. Attacking squads move in formation, then bound (one team advances cover to cover while the other and the MG hold and fire), then assault the objective with grenades. Defending squads spread over the cover. Squads worn down to two men fall back to a spawn and join another squad. Reinforcements fill under-strength squads. |
| Suppressive fire | Implemented | MG gunners (and some riflemen) fire at the last known enemy position when nobody is in sight, never through friends or into a wall in front of them. |
| AI level of detail | Implemented | Soldiers beyond 150 m think half as often, beyond 400 m a quarter as often, and animate at a lower rate. Measured: all AI and physics about 0.1-0.25 ms per frame on the M4. |
| AI density setting | Implemented | See Priority 2 (Low x0.6 to Ultra x2.4). |
| Scripted events | Implemented | Event director with timed and conditional events (also for story mode). Westerplatte: 04:45 opening salvo from the battleship on the gate, radio reports, a dive-bomber raid by three Ju 87 (real aircraft, bombs on the barracks area; verified), repeated naval fire on the next objective, the barracks smouldering afterwards. Bzura: start of the counter-offensive, German artillery on the bridge, reconnaissance report of the convoy. Air map: the bombed junction burns. Time is compressed and the mission text says so. |
| Ambient activity | Partial | Distant gunfire with flashes beyond the battlefield, smoke columns (Nowy Port, the village, the manor), convoys on the move. No non-combat routines yet (soldiers idling, smoking, digging). |
| Westerplatte expansion | Implemented / Needs assets | Added Guardhouses No. 3 and No. 4, outposts by the wall, on the railway and at the beach, the wrecked NCO house, three trench lines (parapet, parados, duckboards and fire-step cover points), more wire, sandbags and crates, a Guardhouse No. 4 spawn. Trenches are built up rather than dug because the terrain grid is 4 m. |

## Priority 4: Story mode "The September Campaign – Poland 1939"

| Feature | Status | Notes |
|---|---|---|
| Campaign structure | Implemented | Seven missions in historical order, unlocked one after another: First Day (air), Westerplatte, Railway Gate, Bzura (tanks), Retreat, Defend Warsaw, Last Resistance. Story Mode is the first entry of the main menu. |
| Named characters | Implemented | Seven fictional characters (pilot, NCO, officers, a machine gunner who carries the Bzura-Warsaw arc, a volunteer first-aid worker in Warsaw, a battalion commander at the end), marked as fictional in the game. |
| Briefings, dialogue, events | Implemented | Briefing with character lines, objectives, historical background and a dramatisation label. In-mission radio dialogue on timers and conditions (gate lost, bombers shot down, bridge taken, last lorry across), mission-specific barrages, smoke and distant guns. |
| Historical accuracy | Implemented | Historical notes stick to facts (dates, units, outcomes). Missions that invent an action are labelled "Dramatised" (Railway Gate, Retreat, Defend Warsaw, Last Resistance); the others say the characters are fictional and what is compressed. |
| Progression and saves | Implemented | Completion is saved (browser storage, will sync with the online account once set up); debrief with outcome text, next mission, retry. Verified by forcing a mission win. |
| New Warsaw map | Implemented / Needs assets | Western district with perimeter blocks of 3-5 storey tenements (window grids, shop fronts, cornices), a square with a church, a tram depot, a park, the railway embankment, allotments, barricades with an overturned tram, sandbags and steel obstacles. German tanks support the attack. Invented street plan. |
| Mission variety | Partial | Missions reuse the capture/hold/protect objective types. No mission-specific cutscenes or voice acting (text radio only). |
| Performance note | Needs testing | Warsaw: about 770k triangles and 1 100 draw calls from a street view on the M4 (soldier and vehicle models are many small meshes; merging them is a planned optimisation). |

## Part 13: barracks, hangar, garage and customisation

| Feature | Status | Notes |
|---|---|---|
| 3D previews | Implemented / Needs assets | Barracks room (bunks, rifle rack, lamp), aircraft hangar (arched roof, daylight), vehicle garage (brick, workbench, drums). Drag to rotate, wheel to zoom, slow turntable when idle. Same model classes as in battle. |
| Soldier customisation | Implemented | Per side: class, preferred weapon (only weapons the class may carry), uniform (field uniform, faded, greatcoat), headgear (helmet, helmet with foliage, field cap: rogatywka wz. 37 or Feldmütze M34), face, equipment (backpack, bread bag, gas mask, medical bag). Verified that the deployed soldier carries the chosen weapon and wears the chosen headgear; first-person sleeves follow the uniform. AI soldiers get varied, mostly regulation looks. |
| Aircraft customisation | Implemented | Paint scheme (Polish 1939 standard or weathered, German RLM 70/71 splinter or RLM 70), fuel load 30-100 %, bombs on or off; take-off mass and wing loading shown and used by the flight model (verified: half fuel, no bombs on the PZL.23B). |
| Tank customisation | Implemented | Camouflage (Polish 1936 three-tone or khaki, German grey-and-brown or grey) on the real model; ammunition mix standard, more AP or more HE (verified on the 7TP). |
| Specifications | Implemented | The aircraft, armour and weapon tables moved to Customization > Specifications. |

## Part 14: online accounts (Supabase)

| Feature | Status | Notes |
|---|---|---|
| Database schema | Implemented | `supabase/schema.sql` was run in the project: profiles (username, public statistics), player_data (cloud saves), friendships, parties, party_members, all with row-level security; a sign-up trigger creates the profile; `username_available()` lets the sign-up form check names. Verified from outside: all five tables exist, a signed-out visitor sees no rows and cannot write. |
| Auth URLs | Implemented | Site URL `https://ww2-poland-1939.vercel.app`; redirect URLs for the live site and `http://localhost:5173`. |
| Connection to your project | Implemented | Project URL and publishable key set locally (git-ignored `.env.local`) and in Vercel (production, preview, development). Verified: the game reaches the auth server, and a sign-in with a made-up address is rejected by it ("Invalid login credentials"). |
| Registration, login, logout, password reset | Needs testing | Everything is in place; no account has been created yet, so the first real sign-up (confirmation email, profile row, cloud save) is still to be tried. Supabase's built-in email service only sends a few emails per hour. |
| Cloud saves with local sync | Needs your Supabase project | Settings, key bindings, profile, customisation and campaign progress; the newer copy wins after sign-in, later changes upload after 2.5 s. |
| Friends and parties | Needs your Supabase project | Friend requests by username, accept, remove, friends' statistics. Parties: tables only, used once multiplayer exists. |
| Without configuration | Implemented | The profile screen says accounts are not set up and keeps everything local. No fake login. |
| Credentials | Implemented | Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (public key) from environment variables; `.env*` files are git-ignored; no service-role key anywhere. Setup steps in `docs/ONLINE.md`. |

## Part 15: main menu

| Feature | Status | Notes |
|---|---|---|
| New main menu | Implemented | STORY MODE, MULTIPLAYER, INFANTRY, AIRCRAFT, TANKS, CUSTOMIZATION, PLAYER PROFILE, SETTINGS. |
| 3D soldier or aircraft | Implemented | The landing page shows your customised soldier at ease in the barracks (or your aircraft in the hangar, or your tank in the garage: "Show on the main menu" in Customization), with your name, account state and statistics at the top. |
| Multiplayer | Partial | Rooms with join codes over Supabase Realtime, up to 4 players, host-run AI and objectives. Tested between two tabs; see the multiplayer rows in REALISM_UPGRADE_STATUS.md. |

## Priority 5: polish

| Feature | Status | Notes |
|---|---|---|
| Footsteps | Implemented / Needs testing | Procedural steps by ground (grass and fields, road and paving, wood and floors, sand, mud), stride by gait; the player's and nearby soldiers'. Written and running without errors; not judged by ear yet. |
| Sound occlusion | Implemented / Needs testing | Shots and explosions behind walls, buildings or hills (within 700 m) are muffled and quieter, using the same line-of-sight test as the AI. |
| Vehicle interiors | Implemented / Needs testing | Outside sound is muffled inside: most in a closed tank, some in a truck cab or enclosed cockpit, little in the open-cockpit P.11c and P.7a or an open car. |
| Radio | Implemented | Crackle and tone before each radio message. Text only, no voice acting. |
| Voice acting, music | Not implemented | Needs recorded assets. |

## Summary of what still needs you

- A first real sign-up on the live site (Player Profile > Create account), to confirm the email link, the profile and the cloud save end to end.
- Frame rate and feel on your Windows PC (Show FPS in Settings), and sound by ear.
- Photo-real look, voices and music need art and audio assets; everything here is procedural.
