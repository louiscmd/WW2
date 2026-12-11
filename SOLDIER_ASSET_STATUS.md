# Soldier asset status

_Updated 28 November 2026. Built with Blender 5.3 on the Windows PC (`tools/blender/soldier.py` with
`soldier_body.py`, `soldier_clothes.py`, `soldier_bake.py`), exported to `public/models/soldier.glb` and checked in
the game. Before/after: `docs/soldier_before_after.png`. Preview renders: `tools/blender/preview_soldier2.py`._

## Status

| Item | Status | Notes |
|---|---|---|
| Anatomical base body | **Done** | Blender Studio's CC0 realistic male base mesh (Human Base Meshes 1.4, "Body Male - Realistic" by Dan Ulrich), downloaded with your permission from download.blender.org, stored as `tools/blender/src/human_male_cc0.blend`. 1.75 m. |
| Joints | **Done** | Found from the mesh (cross-sections, anthropometric ratios); wrist corrected so the hand is 0.19 m and the forearm 0.25 m. |
| Grip hands | **Done** | Temporary finger skeleton fitted to each finger and the thumb, posed round a 35 mm handle, applied. Clean from four angles. |
| Helmets | **Done** | M35 and wz. 31 fitted to the measured head: brim above the eyebrows, rim high at the front and low over the ears and neck (the M35's flared skirt), liner clearance, ventilation lugs, leather chin straps along the jaw. |
| Field caps | **Done** | German M34 side cap with turned-up flap, eagle on the crown and the black-white-red cockade on the flap; Polish rogatywka wz. 35 with band, four-cornered crown, black peak and the crowned eagle badge on the band. |
| German 1939 uniform | **Done** | M36 tunic grown from the body (no muscle shapes at the chest; some at the upper arm), one-piece skirt on the convex outline of the hips and thighs, collar grown from the tunic's own neck edge (no gap), placket, five buttons, pleated pockets with scalloped flaps and buttons, shoulder straps lying on the shoulders; trousers; marching boots with soles. |
| Polish 1939 uniform | **Done** | wz. 36 tunic, stand collar with dark blue branch patches, four pockets, buttons, trousers bloused over puttees, ankle boots. |
| Kit attachment | **Done** | Nothing floats: the belt follows the outer outline of the uniform; pouches, bayonet, spade and bags hang on belt loops that go over the belt, rest flat against the body (turned to the surface, not bent); Y-straps run on the cloth over the shoulders to a D-ring at the back and hook onto the belt; the Polish gas-mask bag hangs on a sling over the right shoulder; the canteen sits on the bread bag. Only the sleeves follow the arm bones (the skirt no longer gets dragged by the hands); the skirt follows the thighs halfway. |
| Soft cloth | **Done (baked)** | Per nation: a fold field (elbow and cuff bunching, armpit drag folds, gathering above the belt, skirt folds, creases behind the knee, trousers bunched over the boot tops or bloused over the puttees, wound puttee strips, leather creases) displaces a subdivided copy, baked to a 2048 normal map; contact shadows from all the kit, mud toward the feet and slight wear baked to a 1024 detail map. The game still tints per uniform variant. |
| Hair, eyes and skin | **Done** | Short haircut with a clean hairline; eyeballs with iris. Head and hands carry a normal map baked from the base mesh's sculpt (brow, eyelids, lips, ears, knuckles) and a detail map with eyebrows, stubble on the jaw and upper lip, redder lips, cheeks and ears, and occlusion in the eye sockets; the game still tints the skin tone. |
| Insignia | **Done (first version)** | `tools/blender/soldier_insignia.py`: one 256 px texture drawn in code, decals projected onto the cloth and helmets (they follow the curve, 1-1.5 mm off the surface). Germany: breast eagle on its dark green backing above the right pocket, collar tabs with two Litzen each, M35 tricolour shield (right side) and eagle (left side), M34 cap eagle and cockade. Poland: rogatywka eagle badge. **The German eagles are drawn without the swastika and wreath** (deliberate). One extra material per close soldier; left out of the distant levels of detail. |
| Faces | **Done (variation)** | Six face shape keys on the head (jaw width, face length, nose, brow ridge, cheeks, ears), smooth fields round the measured nose and chin, cranium untouched so helmets still fit; exported as morph targets (+260 KB). The game gives each soldier a random mix (positive and negative) and +-2 % height, on top of the four skin tones. Checked in Blender renders and in game (three soldiers side by side). |
| Rig and animations | **Done, extended** | Same 23 bones. Clips: idle, walk, run, sprint, crouch idle, crouch walk, **prone idle, prone crawl** (new), death. **Bug fixed:** the hips' vertical drop was written on the wrong bone axis since the original rig, so crouching (and the death fall) slid the body sideways instead of lowering it; checked in game (hips at 0.53 m crouched). |
| Levels of detail | **Done** | Full, middle (25-80 m) and far (beyond 80 m) per nation. The middle and far versions are baked into one texture each with the nation's standard colours: one draw call instead of about 15. |
| Engine import | **Done, tested** | Menu, battle (Polish and German), third-person close-ups, first person. Material names `uniform.de` / `uniform.pl` etc. are tinted as `uniform` by the game. |
| 1944 soldiers (Omaha part 2) | **Done (first version, 11 Dec)** | US Army (`us`): M1941 jacket, darker OD wool trousers, M1938 leggings, russet shoes, M1923 cartridge belt (10 pockets), canteen, first-aid pouch, haversack straps, Navy life belt, assault gas mask bag on the chest, M1928 haversack with T-handle shovel and bayonet, M1 helmet (rolled edge, liner, loose straps) with optional net, 29th / 1st Division patches, PFC and SSgt chevrons, 29th NCO helmet stripe. Germany 1944 (`de44`): M43 blouse, gaiters and ankle boots, 1939 kit, M42 (no decals) with optional net, Gefreiter chevron (classes 1-2), two Obergefreiter chevrons (class 3), Unteroffizier Tresse. Previews `docs/soldier_1944_preview.jpg`, `docs/soldier_1944_closeups.jpg`. Model file 9.1 MB (was 5.3 MB). |
| Performance | **Measured** | Westerplatte, 31 soldiers: about the same draw calls and triangles as the old model (within 3 %). Model file 4.3 MB (was 1.2 MB). Frame rate not measured in a visible window. |

## First-person hands

**Fixed (28 Nov):** the left hand used to float beside the rifle as an open palm. The cause was reach, not the grip:
the fore-end was 0.70 m from the left shoulder and the arm reaches 0.54 m to the wrist, so the IK stopped short. The
first-person arms now stand bladed like a rifleman (chest turned 0.45 rad, left shoulder forward 0.4 rad), the
fore-end is 0.55 m from the shoulder and the hand closes round it (wrist 9 cm from the handle centre, as designed).
Checked in game with the Polish rifle, hip view. Aim-down-sights not checked separately.

## Hand motions in third person (new)

Other soldiers no longer freeze with the rifle up while they reload. Procedural motions in `riggedSoldier.ts`
(`handPath`) drive the right hand along key points on the weapon and the body, with the weapon lowered and canted:
- **Bolt-action reload (stripper clip):** open the bolt, the hand to the belt pouch, back above the receiver, press the
  rounds down twice, close the bolt, back to the grip. Timed to the weapon's reload.
- **Magazine weapons:** empty magazine out, a fresh one from the pouch, in, cock, grip.
- **After each bolt-action shot:** up, back, forward, down on the bolt, timed to the firing cycle.
- **Grenade throw:** the rifle drops to the left hand muzzle-down; the right arm winds up behind the head and swings
  through.
Checked in game, frozen at several points of each motion, on a German rifleman.

## Prone (new gameplay)

Lying down is a stance in the game now (key Z; crouch or jump gets up): 0.45 m/s crawl, collision height 0.55 m,
eye at 0.38 m, hit zones laid out along the body, tighter spread and less recoil, quiet movement. AI machine gunners
lie down behind the bipod to fire from a position; riflemen pinned in the open go flat and get up to move. Synced
in multiplayer.

## Still to do (honest list)

- **Skin texture:** eyebrows, stubble, lips, skin tone variation; the face is plain.
- **Kit materials:** leather, canvas and metal are flat colours; the German pouches are simple rounded boxes (no flap straps or rivets).
- **Insignia still missing:** shoulder-strap piping and numbers, Polish collar zigzag or regimental badges, rank insignia (all soldiers are privates). The eagles are stylised silhouettes, not woven detail.
- **Body types:** one body build (only height varies, +-2 %). Faces vary by shape keys, not by different heads; the hairline at the temples is stepped (visible under caps).
- **Animations:** no cover, vehicle entry or hit reactions. Reloading, the bolt cycle and the grenade throw are procedural hand motions (below), not authored clips; the body does not turn or crouch into them.
- **Other nations:** none yet; the garment code works from joints, so each nation needs garment rules, kit and headgear, not a new body.
