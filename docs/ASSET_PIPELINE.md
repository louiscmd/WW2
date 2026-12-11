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

Soldiers (`tools/blender/soldier.py`, one `public/models/soldier.glb`): four variants on one skeleton and one set of
clips, chosen by `soldierVariant()` in `src/sim/nations.ts`: `pl`, `de` (1939), `us` (US Army, Omaha 1944) and
`de44` (Germany 1944, used whenever Germany fights anyone but Poland). Each has `<v>_kit`, `lod1_<v>`, `lod2_<v>`;
headgear `helmet_wz31`, `helmet_m35`, `helmet_m1` (+`_net`, `_nco`, `_off`), `helmet_m42` (+`_net`), caps; packs
`pack`, `pack_us`; insignia meshes `us_patch29`, `us_patch1`, `us_rank_pfc`, `us_rank_ssgt`, `de44_rank_gefr`, `de44_rank_ogefr`,
`de44_rank_uffz` (shown by class in `riggedSoldier.ts`). The 1944 cloth normal maps are 1024 (1939: 2048).
Previews: `tools/blender/preview_soldier44.py -- <out_prefix> [glb]` (1939 soldiers beside the 1944 ones).

## Tanks: `public/models/tanks/<id>.glb`, scripts `tools/blender/tanks/<id>.py`

Ids are the `TankSpec.id` values in `src/sim/armor.ts` (`7tp`, `vickers_e`, `tks`, `pz1b`, `pz2c`, `pz3e`, `pz4c`, and the
1944 `m4a1` and `m4a1dd`, both built by `tools/blender/tanks/m4a1.py`).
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

Optional extras (the game ignores what it does not look for): crew eye empties `cam_driver` (top level), `cam_gunner`
(child of `gun`), `cam_commander` (child of `turret`); `bow_mg_muzzle` (top level, a hull MG). DD tanks: the top-level
meshes `dd_screen_down` (folded flotation screen) and `dd_screen_up` (raised), material `canvas`; the game shows the
raised one in water deeper than about 0.55 m and never LOD-switches them. White national markings and bumper codes
of the 1944 tanks are flat meshes in a plain `decal_white` material.

M4A1 (75 mm, mid production, 743rd Tank Battalion at Omaha): cast hull lofted from rings, small-hatch hoods with
applique, VVSS (3 bogies, trailing return rollers), T51 rubber-block track link (rubber block, steel connectors and
guide horn: the link template has two materials), M34A1 gun shield with the coax on the left and the M70 telescope on
the right, .50 cal on the roof. `m4a1` carries the deep-wading trunks; `m4a1dd` the DD screen and propellers. The
measured length (about 6.5 m) is over the barrel and the trunks or the screen's bow; the hull is the spec's 5.84 m.
Build and previews: `blender -b --factory-startup --python tools/blender/tanks/m4a1.py -- [--only m4a1|m4a1dd]
[--preview <dir> [--views a,b] [--screen-down]]`.

## Landing craft: `public/models/boats/<id>.glb`, script `tools/blender/boats.py`

`lcvp` (LCVP "Higgins boat", 11.05 m x 3.30 m, 36 troops). Build and previews (including the angle of the reference
photograph): `blender -b --factory-startup --python tools/blender/boats.py -- [--preview <dir>] [--no-bake]`.
Frame: in Blender the boat faces **+Y** (game -Z), right +X, origin on the keel at mid-length, keel bottom at z = 0.
Nodes: `hull_*` (static, baked `army_paint` dark grey-green, planked `wood` well floor, `steel`, `gun`, `decal_white`
hull number), `RAMP_PIVOT` (empty on the ramp hinge, rest = closed; the game sets `rotation.x = -angle`, about 80-110
degrees when it rests on the sand) with `ramp_*` and `ramp_lod1` under it, `hull_lod1`, empties `SEAT_1..SEAT_36` (feet
on the well floor, rows from the ramp aft: exit order), `COXSWAIN`, `DOOR`, `MG_L`, `MG_R`, `PROP`, and `COL_<surface>_*`
boxes (scale = half extents): steel (6 mm plate: ramp, well sides, coxswain box) and wood (plywood stern, floor). The
game's hit and collision boxes (`src/entities/boat.ts` HULL_BOXES) use the same numbers; keep them in step.
The game cuts the well out of the sea (`Water.setHoles`), so the floor may sit below the waterline as on the real boat.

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

## Emplaced weapons: `public/models/emplaced/<id>.glb`, script `tools/blender/emplaced.py`

Ids (list in `public/models/emplaced/index.json`): `ckm_wz30` (Polish Browning wz. 30 on the tripod wz. 30),
`ckm_wz08` (Maxim wz. 08 on the sledge mount), `mg34_lafette` (MG 34 on the Lafette 34), `bofors_wz36` (40 mm
Bofors wz. 36, deployed carriage), `flak30` (2 cm Flak 30 on its triangular ground mount). Build:
`blender -b --factory-startup --python tools/blender/emplaced.py -- [ids...]`; preview renders:
`tools/blender/preview_emplaced.py -- in.glb out_prefix [q34 left right front back top close eye]`.

Frame (glTF, as loaded by three.js): the weapon faces **-Z** (game forward), +Y up, +X right, ground at y = 0,
origin on the traverse axis on the ground. Metres, real dimensions.

Hierarchy and node names (rotate only the two pivots; their rest rotation is identity):
- `base_<material>` (+ `base_<material>_lod1`): fixed parts (tripod, sledge, carriage, ground mount), at the root.
- `MOUNT_PIVOT` (empty, root): the traverse axis. Yaw = `rotation.y` (positive turns the muzzle to the left).
  Children: `traverse_<material>` meshes (pintle/yoke, upper carriage, seats, handwheels, ammunition box and belt
  of the machine guns) and `ELEV_PIVOT`. glTF extras on MOUNT_PIVOT (`userData` in three.js): `traverseMin`,
  `traverseMax`, `elevMin`, `elevMax` (degrees) and `name`.
- `ELEV_PIVOT` (empty, child of MOUNT_PIVOT): the elevation (trunnion) axis. Pitch = `rotation.x`, **positive
  raises the muzzle**. Children: `elevate_<material>` meshes (the gun and its cradle) and the empties below.
- Empties (position only):
  - `MUZZLE` (under ELEV_PIVOT): muzzle on the bore axis; the bore points along the pivot's local -Z.
  - `SIGHT_EYE` (under ELEV_PIVOT): where the aiming eye goes; `SIGHT_FRONT`: the front sight/foresight ring
    centre (SIGHT_EYE -> SIGHT_FRONT is the line of sight, parallel to the bore). Bofors: `TRAINER_EYE` too.
  - `FEED` (under ELEV_PIVOT): where ammunition goes in (belt feedway, clip guides, magazine).
  - `GRIP_L`, `GRIP_R`: hand targets (spade grips / tripod trigger grip under ELEV_PIVOT; handwheel or crank
    handles under MOUNT_PIVOT on the AA guns).
  - `GUNNER`: the gunner's pelvis position facing forward, extras `pose` (`sit` on the ground, `seat` on a gun
    seat, `prone`, `kneel`, `stand`) and `role`; `CREW_<n>`: other crew (loader, trainer, ammunition number).
    Under MOUNT_PIVOT when they turn with the gun, at the root when they stay put.
- Material groups per model (one baked texture set per material, shared by all three parts): `steel`,
  `paint`, `wood`, `bakelite`, `belt`, `brass`, `links`, `pad`, `rubber`, `seat`, `shell`, `glass`.
  Textures come from `tools/blender/pbr.py`: base colour, roughness (G) + metallic (B) in one image, normal.

The machine guns' ammunition box and belt traverse with the gun (the loader drags the box), so the belt stays on
the feedway; it does not follow elevation (small gap at the elevation limits). Limits used: ckm wz. 30 +-35 /
-12..+15, ckm wz. 08 +-30 / -15..+15, MG 34 Lafette +-30 / -15..+18, Bofors 360 / -5..+90, Flak 30 360 / -12..+90.

## Hand weapons: PBR finishes

`tools/blender/weapons.py` bakes with `wlib.bake_material` (diffuse colour pass) except the anti-tank rifles
(`kb_ppanc_wz35`, `pzb38`), which use the `pbr.py` finishes (`finish(..., baker=P.bake)`): blued steel with edges
worn bright and oil in the crevices, the Ur's bolt in the white, oiled stock wood with growth rings, pores and
handled edges, Bakelite and rubber. The diffuse pass scales the colour of metallic materials by (1 - metallic),
which made the older blued steel bake almost black; move other weapons to `pbr.py` when they are next rebuilt.

## Hand weapons of June 1944: `tools/blender/weapons44.py`

US (M1 Garand, M1903A4, Thompson M1A1, BAR M1918A2, M1911A1, M1A1 bazooka, Mk 2 grenade) and German 1944 (MP 40, MG 42,
P 38, Gewehr 43 and G 43 with ZF 4, StG 44, Panzerfaust 30). Same contract as `weapons.py` (it imports its helpers), all
with the `pbr.py` finishes (Parkerized US steel, olive drab or dark yellow paint on the launchers). Extra nodes: `magazine`
(magazine, M1 clip, MG 42 belt drum, the Panzerfaust's warhead) and `rounds` (cartridges in the M1's open receiver); the
game hides them while a magazine is out and once a single-shot launcher is empty. Point `mag` = magazine centre. The
bazooka's sights are on the LEFT of the tube (sight line 40 mm left, 30 mm up). Build:
`blender -b --factory-startup --python tools/blender/weapons44.py -- [ids]`; previews (side, three-quarter, sight picture
from the game's eye relief): `... --python tools/blender/preview44.py -- <out_dir> id [id ...]`.

## Animals: `public/models/animals/<id>.glb`, script `tools/blender/horse.py`

List: `public/models/animals/index.json` (`{"ids": ["horse_pl"]}`). Build:
`blender -b --factory-startup --python tools/blender/horse.py`; check (re-imports the glb, prints bones, clips,
empties, triangles, and renders side / 3/4 / front / back / close-ups plus walk, trot, canter, gallop and death strips):
`... --python tools/blender/horse.py -- check <preview_dir>`.

`horse_pl`: Polish cavalry troop horse of 1939 (warmblood, 1.60 m at the withers) with the wz. 25/36 saddle, folded
blanket, girth, breast collar, stirrups, front and rear saddlebags, greatcoat roll, carbine scabbard (right), sabre
(left) and a snaffle bridle with reins. The body is a signed distance field (anatomical masses joined by smooth
unions) polygonised with OpenVDB and decimated; tack is fitted to it by ray casts.
- Frame like the soldiers: +Y up, faces -Z, metres, origin on the ground between the hooves.
- Meshes: `horse` (materials `coat`, `mane_hair`, `hoof_horn`, `eye`) and `tack`. `coat` is the only material
  the game tints; it carries a `COLOR_0` mask (black points on the lower legs, darker muzzle) that multiplies
  the tint. Do not use `coat|hide|horse|body` in any other material name. LOD0 is about 20k triangles. The
  separate `horse_pl_lod1.glb` (same rig and clips, about 5k triangles) is not loaded by the game yet.
- Skeleton: `root`, `spine_01..03`, `neck_01`, `neck_02`, `head`, `tail_01..03`, `leg_{FL,FR,HL,HR}_{upper,lower,
  cannon,hoof}` (left = -X).
- Clips (in place, `root` never moves): `idle` 3.0 s, `walk` 0.933 s (1.7 m/s, 4-beat), `trot` 0.667 s (4 m/s,
  diagonal pairs), `canter` 0.5 s (7 m/s, left lead), `gallop` 0.467 s (12 m/s, transverse, with suspension), all
  looping; `death` 2.4 s (falls on its left side, ends still). Hooves are planted by IK during stance, so a
  locomotion clip played at `timeScale = speed / clipSpeed` does not slide.
- Empties (children of the `spine_02` joint, so they ride the gait): `SADDLE` (rider's hip joints, facing -Z),
  `STIRRUP_L/R` (top of the stirrup treads), `REINS` (hands), `CAMERA_FP` (rider's eye, 2.34 m).
- `hitBoxes` extra on the root (`horse_pl` armature node): JSON `[{zone, c, h}]`, centre and half extents in the
  model frame, zones `body`, `neck`, `head`, `leg_FL/FR/HL/HR`.
