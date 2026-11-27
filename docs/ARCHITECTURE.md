# Architecture

## Layers

```
 ui/  (DOM menus, canvas HUD)            game/  (Battle session, scenarios, player controller)
            \                              /
             \--------- entities/ ---------/      ai/  (soldier, tank, pilot AI)
                     (Soldier, Tank, Aircraft, projectiles, effects)
                               |
                     world/  (collision, navigation, map building, rendering)
                               |
                     sim/   (pure simulation: no DOM, no WebGL)       core/ (math, input, audio, settings)
```

- **`src/sim` is pure.** It has no rendering, DOM or timers, so it runs in Node (the unit tests do this) and can run on a multiplayer server unchanged. Ballistics, the flight model, the armour model, the injury model and mission logic all live here.
- **Data-driven content.** Weapons, munitions, loadouts, aircraft, tanks and scenarios are plain data tables. Adding a weapon or vehicle means adding one entry; aircraft aerodynamics are derived automatically from historical performance (`calibrate()` in `flight.ts`).
- **One battle context.** Every entity talks to the world through `BattleContext` (`src/entities/types.ts`): firing projectiles, explosions, kill and hit reports. In multiplayer, this is the single point a server would own.
- **Same controls for AI and players.** AI pilots and tank crews set the same control inputs a human does, so they obey identical physics.

## Conventions

- World axes: X east, Y up, Z south (north is −Z). Units: metres, seconds, kilograms.
- Vehicle body frame: forward −Z, up +Y, right +X.
- Soldier and tank `yaw` follow Three.js `rotation.y` (forward = (−sin yaw, 0, −cos yaw)).

## Multiplayer plan (not implemented yet)

| Stage | What | Technology |
|---|---|---|
| 1. LAN prototype | Two browsers on the same network, one Node.js process runs `src/sim` and the battle authoritatively at 30 Hz; clients send inputs, receive snapshots, and interpolate | Node.js + `ws` WebSockets |
| 2. Accounts | Registration, login, profiles, persistent stats | PostgreSQL (Postgres.app is installed locally for development) with a small API; password hashing with Argon2/bcrypt, or Google sign-in |
| 3. Social | Friends list, invitations, parties, private matches | Same API + WebSocket presence |
| 4. Public servers | Server list, matchmaking, more players per battle | Hosted Node processes (e.g. Fly.io, Hetzner) |
| 5. Voice | Squad and crew voice chat | WebRTC |

Rules for this stage:
- **Server-authoritative gameplay.** Clients never decide hits, damage or objectives. They send inputs and may predict locally.
- **No fake online.** Local, LAN and public online play stay clearly separated in the UI, and nothing claims to be online until it really is.

Steam and Epic Online Services don't fit a browser game well. Steam requires a desktop build; EOS has no official browser SDK. They become relevant only if the game is later wrapped as a desktop app (e.g. Electron) for Steam.


## Realism overhaul additions

- `game/interact.ts`: one "press F" option at a time, chosen by distance and view direction (crates, vehicles, treating, repairing).
- `game/events.ts`: event director for timed and conditional battle events (barrages, air raids, radio lines, smoke), used by maps and story missions.
- `game/campaign.ts`: story-mode missions as scenario overrides plus characters, briefings and dialogue; progress in `campaignSave`.
- `ai/squad.ts`: squads over `SoldierAI` (contact sharing, bounding fire teams, suppression, regrouping); `ai/convoyAI.ts` for AI drivers.
- `sim/vehicles.ts` + `entities/vehicle.ts`: wheeled vehicles (drive model, fuel, damage, seats).
- `ui/tacticalMap.ts`: staff map rendered from terrain data; `ui/preview.ts`: 3D barracks/hangar/garage stage behind the menus.
- `online/account.ts`: optional Supabase accounts; local saves stay the source of truth when offline, with a newest-wins sync.
- Battle time scheduling (`Battle.later`) replaces browser timers so pauses and simulation stepping stay consistent.
