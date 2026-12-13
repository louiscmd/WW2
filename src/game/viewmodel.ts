// First-person weapon and hands, rendered in a separate scene on top of the world so the weapon never
// clips into walls. Procedural animation: sway, bob, recoil, bolt cycling, reloading, sprinting, ADS.
import { soldierVariant } from '../sim/nations';
import {
  AmbientLight, BoxGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, Object3D, PerspectiveCamera, Quaternion, Scene, TorusGeometry, Vector3,
} from 'three';
import { clamp, lerp } from '../core/math';
import type { WeaponSpec } from '../sim/infantry';
import { Faction } from '../sim/ballistics';
import { mat, PALETTE } from '../world/assets';
import { FACES, pickIndex, uniformsFor } from '../sim/uniforms';
import { soldierAsset, WeaponModel, weaponModel } from '../world/models';
import { RiggedSoldier } from '../entities/riggedSoldier';
import type { Soldier } from '../entities/soldier';
import { findGrenade } from '../sim/infantry';
import { isAntiTankGrenade } from '../sim/atGrenade';
import { bundleMesh, bundleModelReady, grenadeModel } from '../entities/grenade';

/**
 * Eye to rear sight when aiming down the sights (metres). The MG 34 butt is long; the MP 38 is aimed
 * with the folding stock in the shoulder; the wz. 28 aperture sits close to the eye (a peep sight); a
 * pistol is held out in front of the face; a telescope is looked through at its eye relief. Bolt-action
 * rifles: with the cheek on the comb the real eye is about 34 cm behind the tangent sight, 6 cm behind
 * the cocking piece, which then fills the bottom of a magnified view with the wing safety, bolt shroud
 * and charger guide (what a real eye, focused on the front sight, sees only as a blur). As in other
 * shooters the eye is put a few centimetres further forward, just past the cocking piece, so the
 * receiver ring and the tangent sight frame the picture instead; the sight picture itself (notch,
 * barleycorn, hood) is unchanged apart from the notch looking a little wider.
 */
// Anti-tank rifles: the rear sight sits at the front of a long receiver, and the bolt and cocking piece lie only a
// centimetre under the sight line. With a rifle's 22 cm the eye was inside the receiver, and the end-on bolt and
// receiver filled the lower half of the aimed view; at half a metre the wz. 35's bolt knob and the PzB 38's breech
// and cartridge boxes still covered a third of the screen. As with the Mauser rifles above, the eye is put further
// from the sight than a real cheek weld would (some 64 cm behind the wz. 35 notch, 66 cm behind the PzB 38's), and
// the aimed view is barely magnified (ADS_FOV), so the receiver is a small block under the notch and the field
// around it stays clear. The sight picture itself is unchanged.
// 1944: the M1 rifle's and the Thompson's rear peeps sit close to the eye like the BAR's (a ring seen round the front
// post); the bazooka's peep is close to the cheek on the left of the tube; the Panzerfaust is fired from under the
// arm, the eye well behind its sight leaf, looking over the top edge of the warhead.
const EYE_RELIEF: Record<string, number> = {
  rkm_wz28: 0.13, mg34: 0.38, mp38: 0.27, mors_wz39: 0.36, kar98k_zf: 0.085, kbk_wz29_scoped: 0.085, kb_ppanc_wz35: 0.64, pzb38: 0.66,
  m1garand: 0.12, thompson: 0.14, bar: 0.13, mp40: 0.27, mg42: 0.40, stg44: 0.30, bazooka: 0.08, panzerfaust: 0.42,
  // 1942 Soviet: the PPSh's L-flip rear sight on the receiver, the DP's tangent sight well forward of the pan, the
  // PTRD's sight on the left of the long barrel (as the PzB 38's, the eye kept well back)
  ppsh41: 0.27, dp28: 0.38, ptrd41: 0.62, pzb39: 0.66,
  // Tarawa 1943: the Arisakas' rear sights sit forward on the receiver (open V on the Type 38, the Type 99's aperture
  // leaf), the carbine's peep close to the eye, the Type 96's offset drum sight well forward, the knee mortar held out
  type38: 0.30, type99: 0.24, m1carbine: 0.13, type96: 0.30, type89: 0.40,
  // 1942, British: the SMLE's U-notch leaf sits on the barrel ahead of the action; the Bren's and the Boys' apertures are
  // offset to the left of the gun (the magazine is on top), the Thompson's Lyman peep close to the eye
  smle: 0.26, bren: 0.13, thompson_1928: 0.14, boys: 0.42,
};
const eyeRelief = (spec: WeaponSpec): number => EYE_RELIEF[spec.id] ?? (spec.category === 'pistol' ? 0.38 : spec.scoped ? 0.085 : 0.22);
/**
 * Field of view of the weapon camera when fully aimed (vertical, degrees). The eye focuses on the
 * sights: the weapon layer is drawn magnified (as every modern shooter does) so the notch and the front
 * blade are sharp and readable, while the perspective of the sight picture is kept. The values put the
 * rear notch at some 3-6 % of the screen height (35-65 px at 1080p: rifle notch 5.4 mm at 22 cm, MG 34
 * 5.2 mm at 38 cm, MP 38 4.6 mm at 27 cm, pistol notches 3.8 mm at 38 cm) and the whole rear sight at
 * about a sixth of the screen width (the wz. 28 aperture disc a little more), so the sight never fills
 * the view. The sights lie on the view axis, so the screen centre (where the bullet goes) is the same
 * in both layers.
 */
const ADS_FOV: Record<string, number> = { rifle: 24, smg: 24, mg: 20, lmg: 38, pistol: 22, atRifle: 48, launcher: 50 };
/** Weapons whose sight wants another aimed field than their category's: the aperture (peep) sights. */
const ADS_FOV_ID: Record<string, number> = { m1garand: 36, thompson: 36, m1carbine: 36, type99: 30, thompson_1928: 36, bren: 36 };
const FORWARD = new Vector3(0, 0, -1);
const IDENTITY = new Quaternion();

export class ViewModel {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(60, 1, 0.01, 10);
  private readonly root = new Group();
  private readonly gun = new Group();
  /** Non-weapon item in hand (grenade, bandage, kit, binoculars). */
  private readonly item = new Group();
  private itemKey = '';
  private swap = 0;
  private lastSlot = 1;
  private readonly bolt = new Object3D();
  /** Authored weapon model in hand (null: older procedural weapon). */
  private model: WeaponModel | null = null;
  /** Root positions (grip in camera space) at the hip and when aiming down the sights. */
  private hipPose = { x: 0.15, y: -0.165, z: -0.3 };
  /** First-person arms (rigged soldier, arms only) and the look they were built for. */
  private arms: RiggedSoldier | null = null;
  private armsKey = '';
  private adsPose = { x: 0, y: -0.034, z: -0.22 };
  /** Turn of the weapon that puts its sight line (rear notch to front sight) on the view axis. */
  private readonly adsTurn = new Quaternion();
  /** Rear sight reference point (model frame) and the eye relief, for the aimed pose. */
  private readonly sightRear = new Vector3(0, 0.034, 0);
  private relief = 0.22;
  private specId = '';
  private aim = 0;
  private bob = 0;
  private swayX = 0;
  private swayY = 0;
  private recoil = 0;
  private lastShot = 99;
  scoped = false;

  /** Lights copied from the world every frame (matchWorld), so the weapon and arms are lit like the scene. */
  private readonly sky = new HemisphereLight(0xbfcbd6, 0x4a4535, 0.42);
  private readonly ambient = new AmbientLight(0xffffff, 0.08);
  private readonly sun = new DirectionalLight(0xfff0dd, 2.6);
  /**
   * The open sky behind and above the shooter, as seen by the faces of the weapon turned towards the
   * eye: the rear of the sight leaf, its notch and the front blade. The hemisphere light gives blued
   * (metallic) steel no diffuse light at all, so without it the sight picture is a flat black cut-out.
   * Fixed to the camera, from behind and above the eye, and stronger when aimed (the stock is then
   * under the cheek and out of view).
   */
  private readonly eyeFill = new DirectionalLight(0xdbe4ee, 1);
  private sunShade = 1;

  constructor() {
    this.scene.add(this.sky, this.ambient, this.sun);
    this.eyeFill.position.set(0, 0.5, 1);
    this.eyeFill.target.position.set(0, 0, -1);
    this.camera.add(this.eyeFill, this.eyeFill.target);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.gun);
    this.root.add(this.item);
  }

  /**
   * Same sky, sun and environment as the world, in the same orientation (the camera turns with the
   * player's view). `shade` 0..1 dims the sun when the player stands in the shadow of a wall or roof.
   */
  matchWorld(w: { sun: DirectionalLight; sunDir: Vector3; sky: HemisphereLight; scene: Scene }, viewQuat: Quaternion, shade: number, dt: number): void {
    this.camera.quaternion.copy(viewQuat);
    this.sunShade += (shade - this.sunShade) * Math.min(1, dt * 6);
    this.sun.color.copy(w.sun.color);
    this.sun.intensity = w.sun.intensity * (0.12 + 0.88 * this.sunShade);
    this.sun.position.copy(w.sunDir);
    this.sky.color.copy(w.sky.color);
    this.sky.groundColor.copy(w.sky.groundColor);
    this.sky.intensity = w.sky.intensity;
    this.scene.environment = w.scene.environment;
    this.scene.environmentIntensity = w.scene.environmentIntensity * (0.75 + 0.25 * this.sunShade);
  }

  private buildItem(slot: number, s: Soldier): void {
    this.item.clear();
    const skin = mat(pickIndex(FACES, s.look.face).skin);
    const sleeve = mat(pickIndex(uniformsFor(s.faction), s.look.uniform).color);
    const add = (geo: BoxGeometry | CylinderGeometry, m: ReturnType<typeof mat>, x: number, y: number, z: number, rx = 0, rz = 0): Mesh => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.frustumCulled = false;
      this.item.add(mesh);
      return mesh;
    };
    // Right hand and sleeve (only without the rigged arms)
    if (!this.arms) {
      add(new BoxGeometry(0.07, 0.07, 0.11), skin, 0.02, -0.06, 0.02, 0.3);
      add(new BoxGeometry(0.08, 0.08, 0.3), sleeve, 0.06, -0.11, 0.22, 0.3);
    }
    if (slot === 3) {
      const g = findGrenade(s.grenadeId);
      if (isAntiTankGrenade(g)) {
        // Anti-tank bundle: held by the handle (German) or the wire binding (Polish), heads up.
        const m = bundleMesh(g);
        m.rotation.set(0.25, 0, Math.PI / 2);
        m.position.set(0.0, g.id === 'geballte_ladung' ? 0.13 : 0.1, -0.2);
        m.traverse((o) => { o.frustumCulled = false; });
        this.item.add(m);
      } else if (grenadeModel(s.grenadeId)) {
        // Mk 2 held lever against the palm, fuze up
        const m = grenadeModel(s.grenadeId)!;
        // (the RGD-33 by its handle, head up)
        m.rotation.set(0, 0, s.grenadeId === 'rgd33' ? -Math.PI / 2 : Math.PI / 2);
        m.position.set(0.01, s.grenadeId === 'rgd33' ? 0.02 : 0.01, -0.03);
        m.traverse((o) => { o.frustumCulled = false; });
        this.item.add(m);
      } else if (s.grenadeId === 'stg24') {
        add(new CylinderGeometry(0.035, 0.035, 0.08, 10), mat(0x4c5246), 0.01, 0.13, -0.03);
        add(new CylinderGeometry(0.014, 0.014, 0.26, 8), mat(0x7a5a38), 0.01, 0.0, -0.01);
      } else {
        const egg = add(new CylinderGeometry(0.03, 0.03, 0.07, 10), mat(0x4f5534), 0.01, 0.0, -0.02);
        egg.scale.set(1, 1, 1);
        add(new BoxGeometry(0.02, 0.025, 0.02), mat(0x777770, { metalness: 0.6 }), 0.01, 0.045, -0.02);
      }
    } else if (slot === 4) {
      add(new CylinderGeometry(0.035, 0.035, 0.07, 12), mat(0xe8e4d8), 0.01, 0.0, -0.03, 0, Math.PI / 2);
    } else if (slot === 5) {
      add(new BoxGeometry(0.16, 0.1, 0.06), mat(s.repairKits > 0 ? 0x4a4a40 : 0x6b6a52), 0.0, -0.01, -0.04);
      if (s.repairKits <= 0) {
        add(new BoxGeometry(0.06, 0.02, 0.005), mat(0xb3262b), 0.0, -0.01, -0.0745);
        add(new BoxGeometry(0.02, 0.06, 0.005), mat(0xb3262b), 0.0, -0.01, -0.0745);
      }
    } else if (slot === 6) {
      const dark = mat(0x26261f, { roughness: 0.6 });
      add(new CylinderGeometry(0.025, 0.028, 0.12, 10), dark, -0.04, 0.0, -0.06, Math.PI / 2);
      add(new CylinderGeometry(0.025, 0.028, 0.12, 10), dark, 0.04, 0.0, -0.06, Math.PI / 2);
      add(new BoxGeometry(0.05, 0.02, 0.04), dark, 0.0, 0.0, -0.05);
      // Left hand
      if (!this.arms) {
        add(new BoxGeometry(0.07, 0.07, 0.11), skin, -0.06, -0.06, 0.0, 0.3);
        add(new BoxGeometry(0.08, 0.08, 0.3), sleeve, -0.1, -0.11, 0.2, 0.3);
      }
    }
  }

  private build(spec: WeaponSpec, faction: Faction, uniformColor: number, skinColor: number): void {
    this.gun.clear();
    this.bolt.clear();
    this.model = weaponModel(spec.id);
    this.hipPose = { x: 0.15, y: -0.165, z: -0.3 };
    this.adsPose = { x: 0, y: -0.034, z: -0.22 };
    this.adsTurn.identity();
    this.sightRear.set(0, 0.034, 0);
    this.relief = 0.22;
    this.gun.quaternion.identity();
    if (this.model) {
      const m = this.model;
      this.gun.add(m.high);
      const pistol = spec.category === 'pistol';
      // Aiming: the weapon is turned so that the line from the rear sight (top of the notch, centre of
      // the aperture) to the tip of the front sight lies exactly on the view axis, with the rear sight
      // at the eye relief in front of the eye. The sights then cover the screen centre, where the bullet goes.
      const sr = m.points.sight_rear;
      const line = m.points.sight_front.clone().sub(sr);
      if (line.lengthSq() > 1e-6) this.adsTurn.setFromUnitVectors(line.normalize(), FORWARD);
      this.sightRear.copy(sr);
      this.relief = eyeRelief(spec);
      // Machine guns are carried lower at the hip so the receiver and belt drum stay out of the eye line.
      // Anti-tank rifles (10-16 kg, the PzB 38 with its cartridge boxes on the receiver) are carried low, to the side
      // and a little forward, so the receiver sits in the bottom corner and only the barrel crosses the view.
      const mg = spec.category === 'mg' || spec.category === 'lmg';
      const at = spec.category === 'atRifle';
      // Launchers: the bazooka rides on the right shoulder (the tube passes beside the head), the Panzerfaust is
      // carried under the right arm with the warhead forward.
      const launcher = spec.category === 'launcher';
      this.hipPose = pistol ? { x: 0.12, y: -0.14, z: -0.34 } : mg ? { x: 0.17, y: -0.27, z: -0.2 }
        : at ? { x: 0.18, y: -0.36, z: -0.34 } : launcher ? (spec.disposable ? { x: 0.16, y: -0.26, z: -0.16 } : { x: 0.15, y: -0.16, z: -0.28 })
          : { x: 0.13, y: -0.15, z: -0.17 };
      if (this.arms) {
        this.gun.traverse((o) => {
          o.frustumCulled = false;
        });
        return;
      }
      const skin = mat(skinColor);
      const sleeve = mat(uniformColor);
      const hand = (p: { x: number; y: number; z: number }, size: [number, number, number], rot: [number, number, number]): void => {
        const h = new Mesh(new BoxGeometry(...size), skin);
        h.position.set(p.x, p.y, p.z);
        h.rotation.set(...rot);
        this.gun.add(h);
      };
      hand({ x: 0.0, y: -0.035, z: 0.02 }, [0.06, 0.085, 0.1], [0.5, 0, 0]);
      const sp = m.points.support;
      if (!pistol) hand({ x: sp.x - 0.005, y: sp.y - 0.025, z: sp.z }, [0.065, 0.06, 0.11], [0, 0, 0.35]);
      const arm = new Mesh(new BoxGeometry(0.08, 0.08, 0.32), sleeve);
      arm.position.set(0.05, -0.1, 0.2);
      arm.rotation.x = 0.35;
      this.gun.add(arm);
      if (!pistol) {
        const arm2 = new Mesh(new BoxGeometry(0.08, 0.08, 0.34), sleeve);
        arm2.position.set(sp.x - 0.07, sp.y - 0.09, sp.z + 0.17);
        arm2.rotation.set(0.25, -0.3, 0);
        this.gun.add(arm2);
      }
      this.gun.traverse((o) => {
        o.frustumCulled = false;
      });
      return;
    }
    const wood = mat(PALETTE.wood, { roughness: 0.6 });
    const steel = mat(0x2a2b2d, { metalness: 0.75, roughness: 0.35 });
    const skin = mat(skinColor);
    const sleeve = mat(uniformColor);
    void faction;
    const box = (w: number, h: number, d: number, m: typeof wood, x: number, y: number, z: number, parent: Object3D = this.gun): Mesh => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const cyl = (r: number, len: number, m: typeof wood, x: number, y: number, z: number): Mesh => {
      const mesh = new Mesh(new CylinderGeometry(r, r, len, 10), m);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, y, z);
      this.gun.add(mesh);
      return mesh;
    };
    const L = spec.lengthM;
    const pistol = spec.category === 'pistol';
    if (pistol) {
      box(0.035, 0.11, 0.05, wood, 0, -0.06, 0.03).rotation.x = 0.25;
      box(0.032, 0.035, 0.19, steel, 0, 0.0, -0.05);
      box(0.006, 0.012, 0.006, steel, 0, 0.022, -0.13);
    } else {
      // Stock and fore-end
      const stockLen = spec.category === 'smg' ? 0.25 : L * 0.42;
      box(0.045, 0.1, stockLen, spec.category === 'smg' ? steel : wood, 0, -0.035, 0.1 + stockLen / 2 - 0.05);
      box(0.05, 0.05, L * 0.45, spec.category === 'smg' ? steel : wood, 0, -0.02, -L * 0.2);
      // Receiver and barrel
      box(0.04, 0.045, 0.22, steel, 0, 0.01, -0.02);
      cyl(0.009, L * 0.5, steel, 0, 0.012, -L * 0.42);
      // Sights: rear notch and front post aligned on y=0.04 (the sight line used for ADS).
      box(0.03, 0.012, 0.01, steel, 0, 0.034, 0.03);
      box(0.004, 0.02, 0.004, steel, 0, 0.032, -L * 0.62);
      if (spec.mode === 'bolt' || spec.mode === 'single') {
        this.bolt.position.set(0.035, 0.015, 0.02);
        const h = new Mesh(new CylinderGeometry(0.006, 0.006, 0.05, 6), steel);
        h.rotation.z = Math.PI / 2;
        h.position.x = 0.02;
        this.bolt.add(h);
        const knob = new Mesh(new CylinderGeometry(0.011, 0.011, 0.012, 8), steel);
        knob.position.set(0.045, -0.005, 0);
        this.bolt.add(knob);
        this.gun.add(this.bolt);
      }
      if (spec.category === 'smg' || spec.category === 'lmg') box(0.025, 0.16, 0.04, steel, 0, -0.1, -0.06);
      if (spec.id === 'mg34') {
        const drum = new Mesh(new TorusGeometry(0.05, 0.025, 6, 12), steel);
        drum.rotation.y = Math.PI / 2;
        drum.position.set(-0.07, -0.02, -0.04);
        this.gun.add(drum);
        cyl(0.02, L * 0.45, steel, 0, 0.012, -L * 0.42);
      }
      if (spec.scoped) {
        cyl(0.016, 0.26, steel, 0, 0.075, -0.06);
      }
    }
    // Hands
    const handR = box(0.07, 0.07, 0.12, skin, 0.02, -0.08, pistol ? 0.06 : 0.08);
    handR.rotation.x = 0.4;
    box(0.08, 0.08, 0.3, sleeve, 0.06, -0.12, pistol ? 0.28 : 0.3).rotation.x = 0.3;
    const handL = box(0.07, 0.07, 0.12, skin, pistol ? -0.02 : -0.01, pistol ? -0.09 : -0.05, pistol ? 0.04 : -L * 0.25);
    handL.rotation.z = 0.3;
    box(0.08, 0.08, 0.32, sleeve, -0.08, -0.13, pistol ? 0.24 : -L * 0.1).rotation.y = -0.35;
    this.gun.traverse((o) => {
      o.frustumCulled = false;
    });
  }

  update(dt: number, s: Soldier, aspect: number, fov: number): void {
    const w = s.weapon;
    // Rigged first-person arms (same mesh and skeleton as the soldier, arms only).
    const ak = `${soldierVariant(s.faction)}:${s.faction}:${s.look.uniform}:${s.look.face}`;
    if (soldierAsset() && ak !== this.armsKey) {
      if (this.arms) this.camera.remove(this.arms.root);
      this.arms = new RiggedSoldier(s.faction, s.look, true);
      // Head of the skeleton at the eye: shoulders sit just below and behind the camera.
      this.arms.root.position.set(0, -1.6, 0.1);
      this.arms.root.traverse((o) => {
        o.frustumCulled = false;
      });
      this.camera.add(this.arms.root);
      this.armsKey = ak;
      this.specId = '';
    }
    const uni = pickIndex(uniformsFor(s.faction), s.look.uniform).color;
    const skinC = pickIndex(FACES, s.look.face).skin;
    const key = `${w.spec.id}${s.faction}:${uni}:${skinC}`;
    if (key !== this.specId) {
      this.specId = key;
      this.build(w.spec, s.faction, uni, skinC);
    }
    const itemKey = `${s.slot}:${s.grenadeId}:${bundleModelReady(s.grenadeId)}:${s.repairKits > 0}:${s.faction}`;
    if (!s.weaponInHand && itemKey !== this.itemKey) {
      this.itemKey = itemKey;
      this.buildItem(s.slot, s);
    }
    if (s.slot !== this.lastSlot) {
      this.swap = 1;
      this.lastSlot = s.slot;
    }
    this.swap = Math.max(0, this.swap - dt * 4);
    this.gun.visible = s.weaponInHand;
    this.item.visible = !s.weaponInHand;
    const aiming = s.aiming && !w.reloading && s.busy <= 0;
    this.aim = clamp(this.aim + (aiming ? dt * 6 : -dt * 6), 0, 1);
    const ease = this.aim * this.aim * (3 - 2 * this.aim);
    this.camera.aspect = aspect;
    // Aimed: the weapon layer narrows to the sight field of view (never wider than the world view).
    const adsFov = this.model && !w.spec.scoped ? Math.min(fov, ADS_FOV_ID[w.spec.id] ?? ADS_FOV[w.spec.category] ?? fov) : fov;
    this.camera.fov = lerp(fov, adsFov, ease);
    // Sky light from behind the shooter on the faces turned to the eye (world sky strength, dimmer under a roof).
    this.eyeFill.intensity = this.sky.intensity * (2.5 + 8.5 * ease) * (0.55 + 0.45 * this.sunShade);
    // Aimed with a shouldered weapon, the comb of the stock, the cocking piece and the charger guide pass
    // a few centimetres under and beside the eye: the near plane moves out to 4 cm so they do not smear
    // across the bottom of the view (where the receiver is cut, it is below the bottom edge of the
    // magnified view; the rear sight stays 13 cm or more away and is never clipped).
    const shouldered = !!this.model && w.spec.category !== 'pistol' && !w.spec.scoped;
    this.camera.near = shouldered ? 0.01 + 0.03 * ease : 0.01;
    this.camera.updateProjectionMatrix();
    this.scoped = !!w.spec.scoped && this.aim > 0.9 && s.weaponInHand;
    const speed = Math.hypot(s.vel.x, s.vel.z);
    this.bob += dt * speed * (s.sprinting ? 2.4 : 2.0);
    const bobAmt = (s.onGround ? Math.min(1, speed / 4) : 0) * (1 - this.aim * 0.85);
    if (w.sinceShot < this.lastShot) this.recoil = 1;
    this.lastShot = w.sinceShot;
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.swayX = lerp(this.swayX, 0, Math.min(1, dt * 5));
    this.swayY = lerp(this.swayY, 0, Math.min(1, dt * 5));
    // Base poses. Aimed: the sight line turned onto the view axis, the rear sight at the eye relief.
    this.gun.quaternion.slerpQuaternions(IDENTITY, this.adsTurn, ease);
    if (this.model) {
      const r = this.sightRear.clone().applyQuaternion(this.adsTurn);
      this.adsPose = { x: -r.x, y: -r.y, z: -this.relief - r.z };
    }
    const hip = this.hipPose;
    const ads = this.adsPose;
    let x = lerp(hip.x, ads.x, ease), y = lerp(hip.y, ads.y, ease), z = lerp(hip.z, ads.z, ease);
    let rx = 0, ry = 0, rz = 0;
    // Mouse sway and walking bob; aimed, the weapon stays almost on the sight line.
    const steady = 1 - 0.85 * ease;
    x += Math.cos(this.bob) * 0.012 * bobAmt + this.swayX * steady;
    y += Math.abs(Math.sin(this.bob)) * 0.014 * bobAmt + this.swayY * steady;
    // Recoil kick
    z += this.recoil * (w.spec.category === 'pistol' ? 0.03 : 0.06);
    rx += this.recoil * 0.12;
    // Bolt cycling after a shot (bolt actions only, while rounds remain)
    if ((w.spec.mode === 'bolt') && w.sinceShot < 1.0 && w.ammo > 0) {
      const t = w.sinceShot;
      const cycle = t > 0.15 && t < 0.95 ? Math.sin(((t - 0.15) / 0.8) * Math.PI) : 0;
      rz -= cycle * 0.35 * (1 - this.aim * 0.5);
      this.bolt.position.z = 0.02 + cycle * 0.09;
      this.bolt.rotation.z = cycle * 0.9;
      y -= cycle * 0.02;
      if (this.model?.bolt) {
        // Turn the handle up, then pull the bolt back (glTF frame: bore along +X).
        this.model.bolt.rotation.x = -Math.min(1, cycle * 2.5) * 1.15;
        this.model.bolt.position.x = -Math.max(0, cycle - 0.35) / 0.65 * 0.085;
      }
    } else {
      this.bolt.position.z = 0.02;
      this.bolt.rotation.z = 0;
      if (this.model?.bolt) {
        this.model.bolt.rotation.x = 0;
        this.model.bolt.position.x = 0;
      }
    }
    // Magazine out during the reload (and the M1's clip and the Panzerfaust's warhead gone once fired)
    if (this.model?.mags.length) {
      const r = w.reloading ? w.reloadPhase : -1;
      let show = !(r >= 0.15 && r < 0.7);
      if (w.spec.enBloc || w.spec.category === 'launcher') show = (w.ammo > 0 && !w.reloading) || r >= 0.6;
      for (const m of this.model.mags) m.visible = show;
    }
    // Reload: dip and roll the weapon
    if (w.reloading) {
      const t = w.reloadProgress;
      const k = Math.sin(t * Math.PI);
      y -= k * 0.12;
      rx -= k * 0.5;
      rz += k * 0.6;
    }
    // Bandaging / treating: weapon lowered
    if (s.busy > 0) {
      y -= 0.25;
      rx -= 0.6;
    }
    // Item swap: the hand comes up from below.
    y -= this.swap * 0.2;
    rx -= this.swap * 0.5;
    if (!s.weaponInHand) {
      // Items are held lower and closer than a rifle; binoculars come up to the eyes when used.
      const glass = s.slot === 6 && s.aiming;
      x = glass ? 0 : 0.14 + this.swayX;
      // at the usual hand height, not the weapon's carry height (the anti-tank rifles are carried low)
      y += (glass ? 0.1 : -0.02) - lerp(hip.y, ads.y, ease) - 0.165;
      z = glass ? -0.1 : -0.28;
    }
    if (s.sprinting) {
      x -= 0.06;
      y -= 0.06;
      ry += 0.7;
      rx -= 0.25;
    }
    this.root.position.set(x, y, z);
    this.root.rotation.set(rx, ry, rz);
    this.root.visible = !this.scoped && !(s.slot === 6 && s.aiming);
    if (this.arms) {
      this.arms.root.visible = this.root.visible;
      this.camera.updateMatrixWorld(true);
      if (s.weaponInHand && this.model) {
        const pistol = w.spec.category === 'pistol';
        // handle centres: the pistol grip / wrist of the stock, and the fore-end (pistol: cupped hand)
        // Pistol: the firing hand sits a little lower on the grip so its knuckles stay under the slide
        // and out of the sight picture; the support hand cups it from below.
        // Rifles have no pistol grip: aimed, the trigger hand takes the lower part of the wrist of the
        // stock (palm under it, as when the cheek is down on the comb), so its knuckles stay below the
        // cocking piece and out of the sight picture.
        // The MP 38 and machine-gun pistol grips sit close under the receiver: aimed, the trigger hand
        // also settles a little lower so the top of the hand stays under the receiver, out of the sights.
        const drop = pistol ? 0.024 : w.spec.category === 'rifle' ? 0.045 : 0.02;
        const grip = this.gun.localToWorld(this.model.points.grip.clone().add(new Vector3(0, -drop * this.aim, 0)));
        const support = this.gun.localToWorld(pistol ? this.model.points.grip.clone().add(new Vector3(-0.03, -0.01 - 0.02 * this.aim, 0)) : this.model.points.support.clone());
        this.arms.fpReach(grip, support, this.gun.getWorldQuaternion(new Quaternion()), pistol);
      } else {
        const it = this.item.localToWorld(new Vector3(0, -0.04, 0.03));
        this.arms.fpReach(it, s.slot === 6 ? this.item.localToWorld(new Vector3(-0.07, -0.04, 0.02)) : this.camera.localToWorld(new Vector3(-0.35, -0.7, 0.2)));
      }
    }
  }

  /** Mouse movement makes the weapon lag behind the view slightly. */
  addSway(dx: number, dy: number): void {
    this.swayX = clamp(this.swayX - dx * 0.0002, -0.03, 0.03);
    this.swayY = clamp(this.swayY + dy * 0.0002, -0.03, 0.03);
  }
}
