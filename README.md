# World War II: Poland 1939

A browser-based combined-arms WWII game set during the German invasion of Poland in September 1939:
first-person **infantry**, **flight** with a physics-based flight model, and **tank** combat, against AI.
Built with TypeScript and Three.js. Everything (models, textures, sound) is generated in code, so there are no asset downloads.

## Requirements

- [Node.js](https://nodejs.org) 20 or newer (tested with Node 26 / npm 11)
- A desktop browser with WebGL 2 (Chrome, Edge, Firefox or Safari)
- Keyboard and mouse

## Install and run

```bash
npm install
```

```bash
npm run dev
```

Then open <http://localhost:5173>. Click into the game to capture the mouse; press **Esc** to pause.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs the unit tests (ballistics, flight model and every aircraft's take-off and landing, armour, wheeled vehicles, infantry equipment and grenades, missions, story mode) |
| `npm run typecheck` | TypeScript type check |
| `npm run build` | Production build into `dist/` (static files you can host anywhere) |
| `npm run preview` | Serves the production build locally on port 4173 |

The game is deployed at <https://ww2-poland-1939.vercel.app>; every push to `main` redeploys it.

Online accounts are optional: see [docs/ONLINE.md](docs/ONLINE.md) to connect a Supabase project.

## What you can play

**Story mode, "The September Campaign – Poland 1939":** seven missions from the Polish side in historical order:
First Day (air), Westerplatte, Railway Gate, Bzura (tanks), Retreat, Defend Warsaw, Last Resistance. Fictional characters,
historical notes kept to facts, and invented actions labelled as dramatised.

**Single missions** (either side):

| Mission | Mode | Sides |
|---|---|---|
| **Westerplatte**, 1 Sep 1939 | Infantry: Railway Gate, Guardhouse No. 1, Barracks; naval barrage and a dive-bomber raid | Poland (defend) or Germany (attack) |
| **Battle of the Bzura**, 9 Sep 1939 | Tanks and infantry: the bridge and the village; convoys on the roads | Poland (attack) or Germany (defend) |
| **Over the Countryside**, 2 Sep 1939 | Aircraft: a 40 km theatre with three airfields; intercept or escort a bomber formation | Poland or Germany |

Infantry battles have several spawn points per side (they change with the front), supply crates, wheeled vehicles to drive,
squad-based AI and scripted events. **Customization** has a 3D barracks, hangar and garage for your soldier, aircraft and tank.

## Controls (default keys, all rebindable in Settings > Key bindings)

**Infantry:** `WASD` move, `Shift` sprint, mouse look, `LMB` fire or use the item in hand, `RMB` aim, `R` reload, `Ctrl` (or `C`) crouch,
`Space` jump, `1`-`6` inventory slots (or mouse wheel), `G` throw a grenade, `B` bandage, `F` interact (crates, vehicles),
`H` treat a comrade or repair a vehicle, `M` tactical map, `V` third person.

**Vehicles (trucks, cars, motorcycles):** `W`/`S` throttle and reverse (also starts the engine), `A`/`D` steer, `Space` brake,
`I` engine, `C` camera, number keys change seat, `F` get in or out.

**Tank:** `W`/`S` throttle, `A`/`D` steer, mouse aims the turret, `LMB` main gun, `Space` machine gun, `RMB` gunner's sight,
`1`/`2` AP/HE, `C` camera (third person, gunner, driver, commander), `F` dismount, `M` map.

**Aircraft:** `S`/`W` pitch up/down, `A`/`D` roll, `Q`/`E` rudder, mouse = joystick, `Shift`/`Ctrl` throttle, `I` engine start,
`LMB` or `Space` guns, `B` bomb, `G` gear, `V` flaps, `X` wheel brakes, `N` dive brakes, `C` camera, `RMB` look around, `M` map.

## Project layout

```
src/
  core/      math, input, procedural audio, settings, quality presets
  sim/       pure simulation (no rendering) - unit tested
             ballistics.ts  munitions, drag, penetration of materials
             infantry.ts    weapons, classes, loadouts, crate options, grenades, wounds and bleeding
             flight.ts      6-DOF flight model, 9 aircraft, component damage and crashes
             autopilot.ts   AI flying, take-off and landing
             armor.ts       tanks, drive model, armour penetration, module and crew damage
             vehicles.ts    trucks, cars and motorcycles: drive model, fuel, damage
             uniforms.ts    uniforms, headgear and faces of 1939
             objectives.ts  capture zones, tickets, missions
             terrain.ts     map height functions and layouts (Westerplatte, Bzura, air theatre, Warsaw)
  world/     collision, navigation, map building, streamed terrain, vegetation, roads, liveries
  entities/  soldier, tank, aircraft, wheeled vehicle, AA gun, crate, grenades, projectiles, effects, debris
  ai/        soldier AI, squads, tank AI, pilot AI, convoy drivers
  game/      battle, scenarios, story-mode campaign, scripted events, interaction, player controller
  ui/        HUD, menus, tactical map, 3D preview stage
  online/    Supabase accounts and cloud sync
supabase/    schema.sql (tables and row-level security)
tests/       Vitest unit tests
docs/        ARCHITECTURE.md, ONLINE.md
```

See [UPGRADE_STATUS.md](UPGRADE_STATUS.md) for the status of every feature of the realism overhaul, and
[DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) for the original milestone.
