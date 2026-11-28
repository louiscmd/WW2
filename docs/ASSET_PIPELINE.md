# Asset pipeline: Blender → glTF → game

Blender 5.3 at `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`, always run headless:
`blender -b --factory-startup --python tools/blender/<script>.py [-- args]`.
Shared helpers: `tools/blender/wlib.py` (primitives, lathe/loft, procedural materials, `bake_material`, `decimate`,
`export_glb`), `tools/blender/preview_lib.py` (EEVEE preview renders: `setup()`, `shot(cam, path, loc, target, ortho|lens)`).
Units are metres. Blender is Z-up; glTF export with `export_yup=True` maps Blender (x, y, z) to glTF (x, z, -y).
The game's frame is glTF's: +Y up, right +X.

Every asset must be checked before it is called done: preview renders from at least front, back, both sides,
three-quarter and close-up (read the PNGs and look at them), and the actual glb loaded in the game
(`npm run dev` is already running at http://localhost:5173; open your own browser tab, do not reload tabs you
did not open). `npm run typecheck` and `npm test` must pass. Never leave a Blender-only asset.

Budgets (triangles): soldier 27k full / 6.6k / 1.9k LOD; tank LOD0 ≤ 30k, `_lod1` ≤ 6k; small building ≤ 8k,
large building ≤ 25k. Textures: JPEG, 1024 max per asset unless it is a shared tiling texture.

## Tanks: `public/models/tanks/<id>.glb`, scripts `tools/blender/tanks/<id>.py`

Ids are the `TankSpec.id` values in `src/sim/armor.ts` (`7tp`, `vickers_e`, `tks`, `pz1b`, `pz2c`, `pz3e`).
The list of authored tanks is `public/models/tanks/index.json` (`{"ids": [...]}`); a listed id whose file is
missing falls back to the procedural model, so the index may list tanks before they exist.

Frame: in Blender the tank faces **+Y** (becomes game −Z, the game's forward), right is +X, ground at z = 0,
origin at the middle of the hull footprint on the ground. Overall length, width and height must match the
`TankSpec` (`length`, `width`, `height`; turret `[width, length, height]`, `turretForward`, `barrelLength`)
within 5 %, because hit boxes, collisions and AI use those numbers.

Object names (top-level unless stated):
- `hull*` – everything fixed to the hull (plates, fenders, tools, lights, hatches, exhausts, track guards).
- `wheel_L_<n>`, `wheel_R_<n>`, `sprocket_L/R`, `idler_L/R`, `roller_L/R_<n>` – parts that spin about
  their local X axis, each with its origin at its axle.
- `track_L`, `track_R` – the tracks (modelled links or a link-textured belt following the wheels).
- `turret` – origin at the turret ring centre (rotation pivot, yaw about Z); child meshes `turret_*`.
  Tankettes without a turret (TKS) still have `turret` as the pivot of the gun mount.
- `gun` – child of `turret`, origin on the trunnion axis (elevation pivot, pitch about X); children
  `mantlet*`, `barrel*`; the bore points along +Y.
- `muzzle` (empty, child of `gun`) at the muzzle; `mg_muzzle` (empty) at the machine-gun muzzle.
- `_lod1` suffix: decimated copies used at distance.

Materials: `paint` (the game replaces it with the selected camouflage scheme from `src/world/liveries.ts`,
so keep it a plain material; give it UVs in metres for the scheme's pattern), `steel` (bare metal, tracks),
`rubber` (road-wheel tyres), `glass`, `dark` (vision slits, interiors), `decal_*` (national markings,
tactical numbers: separate thin meshes with their own textured material). Weathering (dirt, chipped edges)
may be baked into a `paint` detail texture only if the game still tints it; otherwise into separate decal
meshes.

## Buildings: `public/models/buildings/<id>.glb`, scripts `tools/blender/buildings/<id>.py`

The list is `public/models/buildings/index.json`. Shared kit: `tools/blender/building_lib.py`.

Frame: origin at **ground-floor floor level** in the middle of the footprint. The front facade (street side,
main door) faces **−Y** in Blender (game +Z of the building frame). A plinth/foundation extends 0.6 m below
z = 0 so the building sits on sloping ground without gaps (the game puts the floor at the lowest terrain
point under the footprint).

Game data are **empties** in the glb:
- `COL_<surface>_<n>`: collision boxes. Empty display type CUBE, size 1, so its **scale is the half extents**.
  Rotation only about Z. `<surface>` is one of `brick`, `concrete`, `wood`, `steel`, `glass`, `earth`,
  `sand`, `sandbag` (bullet penetration and impact sounds depend on it). Walls with openings are several
  boxes around the openings; every floor slab, stair step (rise 0.18-0.2 m, the soldier steps up to 0.5 m),
  landing and roof needs a box. What you see must be what you collide with.
- `DOOR_<n>`: at the middle of each doorway on the ground floor, at floor level. The game keeps the
  navigation grid open through it (AI soldiers can enter).
- `COVER_<n>`: firing positions inside at windows (where a soldier stands to shoot out), at floor level.

Visual meshes: any names except the prefixes above. Materials come from the shared library in
`building_lib.py` and keep its names (`bld_brick_red`, `bld_plaster_ochre`, `bld_roof_tiles`, ...): the game
merges all meshes with the same material name across all buildings of a map into one batch, so every
building must use the library's materials (same name = same textures), with world-space UVs (one texture
repeat per metre unless the library says otherwise). Windows have real openings in the walls, frames,
sashes and glass (`glass` material), doors are real doors (they can stand open), roofs have thickness,
eaves and gutters, chimneys sit on the roof.

Placement in maps: `Builder.building(id, x, z, yaw, floorY?)` (src/world/builder.ts). It returns false if the
model is not loaded; maps keep a procedural fallback.

Dev check in the game: `http://localhost:5173/?kit=1` places every building in the index in a row next to the
first spawn of whichever battle you start (see `src/game/battle.ts`).
