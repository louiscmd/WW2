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

## Priority 2 to 5, Parts 13 to 15

Not started yet in this checkpoint. Tracked in later sections as they are implemented.
