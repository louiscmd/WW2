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
| `npm test` | Runs the 43 unit tests for the simulation (ballistics, flight model, armour, missions, terrain) |
| `npm run typecheck` | TypeScript type check |
| `npm run build` | Production build into `dist/` (static files you can host anywhere) |
| `npm run preview` | Serves the production build locally on port 4173 |

## What you can play

| Mission | Mode | Sides |
|---|---|---|
| **Westerplatte**, 1 Sep 1939 | Infantry: hold or take the Railway Gate, Guardhouse No. 1 and the Barracks | Poland (defend) or Germany (attack) |
| **Battle of the Bzura**, 9 Sep 1939 | Tanks: cross the bridge and take the village | Poland (attack) or Germany (defend) |
| **Over the Countryside**, 2 Sep 1939 | Aircraft: intercept or escort a bomber formation | Poland or Germany |

## Controls

**Infantry:** `WASD` move, `Shift` sprint, mouse look, `LMB` fire, `RMB` aim down sights, `R` reload, `C` crouch, `Space` jump,
`1`/`2` weapons, `B` bandage, `H` treat a comrade (medic) or repair a tank (engineer), `F` enter a vehicle, `V` third person.

**Tank:** `W`/`S` throttle, `A`/`D` steer, mouse aims the turret, `LMB` main gun, `Space` machine gun, `RMB` gunner's sight,
`1`/`2` AP/HE, `C` camera (third person, gunner, driver, commander), `F` dismount.

**Aircraft:** `S`/`W` pitch up/down, `A`/`D` roll, `Q`/`E` rudder, mouse = joystick, `Shift`/`Ctrl` throttle, `LMB` or `Space` guns,
`B` bomb, `G` gear, `V` flaps, `X` wheel brakes, `N` dive brakes, `C` camera (cockpit, chase, free, rear gunner), `RMB` look around.

## Project layout

```
src/
  core/      math, input, procedural audio, settings/profile
  sim/       pure simulation (no rendering) - unit tested
             ballistics.ts  munitions, drag, penetration of materials
             infantry.ts    weapons, 7 classes, loadouts, wounds & bleeding
             flight.ts      6-DOF flight model + 9 aircraft, calibrated from historical data
             autopilot.ts   AI flying
             armor.ts       6 tanks, drive model, armour penetration, module/crew damage
             objectives.ts  capture zones, tickets, missions
             terrain.ts     map height functions and layouts
  world/     collision, navigation (A*), procedural map building, terrain rendering
  entities/  soldier, tank, aircraft, projectiles, effects
  ai/        infantry AI, tank AI, pilot AI
  game/      battle session, scenarios, player controller, first-person weapon
  ui/        HUD and menus
tests/       Vitest unit tests for src/sim
docs/        ARCHITECTURE.md
```

See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) for what works, what doesn't yet, and the next milestones.
