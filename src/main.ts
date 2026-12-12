// Entry point: renderer, game loop and state machine (menu -> briefing -> deploy -> playing -> end).
import './ui/style.css';
import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { audio } from './core/audio';
import { Input } from './core/input';
import { settings } from './core/settings';
import { quality } from './core/quality';
import { Faction } from './sim/ballistics';
import { Battle, DeployChoice } from './game/battle';
import { PlayerController } from './game/player';
import { ScenarioDef, SCENARIOS } from './game/scenarios';
import { Hud } from './ui/hud';
import { Ui, allScenarios } from './ui/menus';
import type { Room } from './online/room';
import type { SupplyCrate } from './entities/crate';
import { TacticalMap } from './ui/tacticalMap';
import { loader, nextPaint } from './ui/loader';
import { account, configured, initAccount } from './online/account';
import { buildingAsset, loadBoatModels, loadBuildingModels, loadModels, loadSoldiersFor, loadTankModels, loadVehicleModels, needsBuildingKit } from './world/models';
import { key } from './core/settings';
import { checkBattle, CheckResult } from './game/acceptance';
import { warmUp } from './game/warmup';

type State = 'menu' | 'loading' | 'deploy' | 'playing' | 'paused' | 'ended' | 'crate' | 'map';

class Game {
  readonly canvas = document.getElementById('game') as HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(75, 1, 0.08, 30000);
  readonly input: Input;
  readonly hud: Hud;
  readonly ui: Ui;
  readonly player: PlayerController;
  battle: Battle | null = null;
  state: State = 'menu';
  private last = performance.now();
  private fpsAcc = 0;
  private fpsN = 0;
  private faction: Faction = Faction.Poland;
  private respawnAt = 0;
  private openCrateRef: SupplyCrate | null = null;
  private vmShade = 1;
  private vmShadeT = 0;
  private tmap: TacticalMap | null = null;
  /** Developer photo mode for the menu world: [x, y, z, lookX, lookY, lookZ]. */
  debugView: number[] | null = null;

  constructor() {
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    // PCF (three.js dropped PCFSoft and switched to PCF at the first shadow render, after the loading warm-up had
    // compiled every shader for the old type: they were all compiled again in the first frames of the battle)
    this.renderer.shadowMap.type = PCFShadowMap;
    this.input = new Input(this.canvas);
    this.hud = new Hud(document.getElementById('hud') as HTMLCanvasElement);
    this.player = new PlayerController(this.camera);
    this.ui = new Ui(document.getElementById('ui') as HTMLElement, {
      startMission: (sc, f) => this.startMission(sc, f),
      startOnline: (sc, f, room) => this.startMission(sc, f, room),
      deploy: (c) => this.deploy(c),
      resume: () => this.resume(),
      redeploy: () => this.redeploy(),
      quitToMenu: () => this.quitToMenu(),
      settingsChanged: () => this.applySettings(),
    });
    window.addEventListener('resize', () => this.resize());
    // The game runs in the normal browser window (tabs and address bar stay visible). F10 toggles
    // fullscreen in the menu and in battle. Capture phase, registered first: no binding or the key
    // rebinding screen can swallow it, and the browser's own F10 (menu bar focus) is suppressed.
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'F10') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.toggleFullscreen();
    }, true);
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'F10') return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) this.unlockKeyboard();
      this.resize();
    });
    document.addEventListener('pointerlockchange', () => {
      if (this.input.locked || this.state !== 'playing') return;
      // Entering or leaving fullscreen can drop the pointer lock for a moment: take it back
      // instead of pausing. Esc (or the mouse leaving the window) still pauses.
      if (performance.now() - this.fsToggledAt < 1500) {
        this.input.lock();
        return;
      }
      this.pause();
    });
    // If the pointer could not be re-captured (e.g. a screen closed with Esc), a click resumes.
    this.canvas.addEventListener('click', () => {
      if (this.state === 'playing' && !this.input.locked) this.input.lock();
    });
    this.applySettings();
    this.resize();
    this.ui.accountLine = () => (account.user ? `Online · ${account.username ?? ''}` : configured() ? 'Not signed in' : 'Local profile');
    loader.progress(0.55, 'Loading soldiers');
    // The loading screen stays until the soldier models for the menu are in (at most 6 s).
    const bootDone = window.setTimeout(() => loader.hide(), 6000);
    void loadModels().then(() => {
      // Show the newly loaded soldier on the landing page; leave any other open section alone.
      if (this.state === 'menu') this.ui.refreshLanding();
    }).finally(() => {
      window.clearTimeout(bootDone);
      if (this.state === 'menu') loader.hide();
    });
    this.ui.mainMenu();
    void initAccount();
    requestAnimationFrame(() => this.frame());
    // A hidden browser tab gets almost no animation frames: keep an online battle (and its network
    // messages) going at 10 Hz so the other players are not frozen.
    window.setInterval(() => {
      const b = this.battle;
      if (!document.hidden || !b?.net || this.state === 'menu' || this.state === 'ended') return;
      b.update(0.1);
      this.checkHostGone();
    }, 100);
  }

  private applySettings(): void {
    const q = quality();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatioCap) * q.renderScale);
    this.renderer.shadowMap.enabled = q.shadows;
    this.battle?.world.applyQuality();
    audio.setVolume(settings.volume);
    this.resize();
  }

  /** Bumped by every startMission: a warm-up still running for an earlier one gives up. */
  private loadTicket = 0;
  private sizeW = 0;
  private sizeH = 0;

  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.sizeW = w;
    this.sizeH = h;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.hud.resize(w, h);
  }

  // ------------------------------------------------------------------------------------------
  /** Online room of the current battle, if any. */
  private room: Room | null = null;

  startMission(sc: ScenarioDef, faction: Faction, room?: Room): void {
    this.room = room ?? null;
    loader.show(sc.title);
    this.ui.clear();
    // nothing runs or draws behind the loading screen (the warm-up below drives the renderer itself)
    this.state = 'loading';
    this.input.enabled = false;
    const ticket = ++this.loadTicket;
    window.setTimeout(async () => {
      try {
        loader.progress(0.1, 'Soldiers and weapons');
        await loadModels();
        loader.progress(0.3, 'Vehicles');
        await loadVehicleModels();
        loader.progress(0.45, 'Tanks and buildings');
        // the building kit only for maps that use it (or for the ?kit=1 check, which places every building), the
        // landing craft and ships only for a landing
        const kit = needsBuildingKit(sc.map) || new URLSearchParams(location.search).get('kit') === '1';
        await Promise.all([loadTankModels(), kit ? loadBuildingModels() : undefined, sc.landing ? loadBoatModels() : undefined, loadSoldiersFor(sc)]);
        if (ticket !== this.loadTicket) return; // another battle was started meanwhile
        loader.progress(0.7, 'Building the map');
        await nextPaint();
        if (ticket !== this.loadTicket) return;
        this.battle?.dispose();
        this.battle = null;
        const b = new Battle(sc, this.renderer, room);
        this.battle = b;
        this.faction = faction;
        // the side chosen in the briefing, already before deploying: radio lines from the first seconds (and the
        // warm-up) are for that side
        b.playerFaction = faction;
        this.renderer.toneMappingExposure = b.world.atmosphere.exposure; // weather-adjusted
        this.player.reset();
        try {
          audio.init();
          audio.startAmbience(sc.mode === 'aircraft' ? 0.6 : 1);
        } catch (e) {
          console.error('Audio failed to start; playing without sound.', e);
        }
        // Longer loading, smooth battle: shaders, textures, the first seconds of the battle and the views from every
        // spawn are done now, behind the loading picture, instead of as stutter in the first minute of play.
        try {
          await warmUp(b, this.renderer, this.camera, (p, step) => loader.progress(p, step), 0.72, 0.98,
            [{ scene: this.player.viewmodel.scene, camera: this.player.viewmodel.camera }],
            () => ticket === this.loadTicket && this.battle === b);
        } catch (e) {
          console.warn('Warm-up failed; the battle starts anyway.', e);
        }
        if (ticket !== this.loadTicket || this.battle !== b) return; // another battle was started meanwhile
        loader.hide();
        this.state = 'deploy';
        this.respawnAt = 0;
        this.ui.deploy(this.battle, 0, true, faction);
      } catch (e) {
        console.error('The battle failed to load.', e);
        if (ticket === this.loadTicket) this.loadFailed();
      }
    }, 30);
  }

  deploy(choice: DeployChoice): void {
    if (!this.battle) return;
    this.battle.deploy(choice);
    this.player.reset();
    this.player.airCam = 'chase';
    this.ui.clear();
    this.state = 'playing';
    this.input.enabled = true;
    this.input.lock();
  }

  private fsToggledAt = -1e9;

  /**
   * F10: fullscreen on / off. Never automatic: the game starts in the browser window. In fullscreen
   * the keyboard is locked where supported (Chrome, Edge), so Ctrl+W goes to the game instead of
   * closing the tab; hold Esc or press F10 to leave.
   */
  toggleFullscreen(): void {
    this.fsToggledAt = performance.now();
    const wasLocked = this.input.locked;
    if (document.fullscreenElement) {
      this.unlockKeyboard();
      document.exitFullscreen?.().catch(() => undefined);
    } else if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
        const kb = (navigator as unknown as { keyboard?: { lock?: () => Promise<void> } }).keyboard;
        return kb?.lock?.();
      }).catch(() => undefined);
    }
    // Still inside the key press: keep the mouse captured across the switch.
    if (wasLocked && this.state === 'playing') this.input.lock();
  }

  private unlockKeyboard(): void {
    (navigator as unknown as { keyboard?: { unlock?: () => void } }).keyboard?.unlock?.();
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.unlock();
    // a single-player battle stops: its engines, sirens and far-battle bed with it (an online one plays on)
    if (!this.battle?.net) audio.setBattlePaused(true);
    this.ui.pause();
  }

  /** Supply crate screen: the battle keeps running; the soldier stands still while choosing. */
  private openCrate(c: SupplyCrate): void {
    const b = this.battle;
    const s = b?.playerSoldier;
    if (!b || !s || !s.alive) return;
    this.state = 'crate';
    this.openCrateRef = c;
    c.inUse = true;
    s.vel.set(0, s.vel.y, 0);
    s.trigger(false, b);
    s.aiming = false;
    this.input.enabled = false;
    this.input.unlock();
    this.ui.crate(s, c, (kind) => {
      s.inventoryChanged();
      if (kind === 'weapon') audio.boltCycle();
      else audio.click();
    }, () => this.closeCrate(true));
  }

  /** Tactical map (M): the battle continues, the player stands still while reading it. */
  private openMap(): void {
    const b = this.battle;
    if (!b) return;
    if (!this.tmap || this.tmap.battle !== b) this.tmap = new TacticalMap(b);
    this.state = 'map';
    const s = b.playerSoldier;
    if (s && !s.inVehicle) {
      s.trigger(false, b);
      s.aiming = false;
    }
    this.input.enabled = false;
    this.input.unlock();
    this.ui.mapScreen(b, this.faction, this.tmap, () => this.closeMap());
  }

  private closeMap(): void {
    this.input.consume(key('map'));
    this.input.consume('Escape');
    this.tmap?.detach();
    this.ui.clear();
    this.state = 'playing';
    this.input.enabled = true;
    this.input.lock();
  }

  private closeCrate(resume: boolean): void {
    if (this.openCrateRef) this.openCrateRef.inUse = false;
    this.ui.viewer.detach();
    this.openCrateRef = null;
    if (!resume) return;
    this.ui.clear();
    this.state = 'playing';
    this.input.enabled = true;
    this.input.lock();
  }

  resume(): void {
    if (!this.battle) return;
    this.ui.clear();
    audio.setBattlePaused(false);
    this.state = 'playing';
    this.input.enabled = true;
    this.input.lock();
  }

  redeploy(): void {
    const b = this.battle;
    if (!b) return;
    if (b.playerSoldier?.alive) b.playerSoldier.die(null, 'redeployed', b);
    if (b.playerTank?.alive) b.tryExitVehicle();
    b.releasePlayerTank();
    if (b.playerAircraft) b.playerAircraft.playerSeat = -1;
    b.stopEngine();
    audio.setBattlePaused(false);
    this.respawnAt = b.time + 3;
    this.state = 'deploy';
    this.input.enabled = false;
    this.ui.deploy(b, this.respawnAt, false, this.faction);
  }

  /** Online client: the host left, so the battle has stopped; back to the Multiplayer page. */
  private checkHostGone(): void {
    if (!this.battle?.net?.hostGone || this.state === 'menu' || this.state === 'ended') return;
    this.quitToMenu();
    this.ui.multiplayerNotice('The host left the game, so the battle ended. Host a new game or join another one.');
  }

  /** A battle could not be built: back to the menu (not a frozen loading screen), with a notice. */
  private loadFailed(): void {
    try {
      this.battle?.dispose();
    } catch (e) {
      console.warn('Could not dispose the partly built battle.', e);
    }
    this.battle = null;
    if (this.room) this.ui.leaveRoom();
    this.room = null;
    loader.hide();
    this.input.unlock();
    this.input.enabled = false;
    this.state = 'menu';
    this.ui.mainMenu();
    this.ui.notice('This battle failed to load. Try again, or reload the page if it keeps happening.');
  }

  quitToMenu(): void {
    if (this.room) this.ui.leaveRoom();
    this.room = null;
    this.input.unlock();
    this.input.enabled = false;
    this.battle?.dispose();
    this.battle = null;
    this.state = 'menu';
    this.ui.mainMenu();
  }

  // ------------------------------------------------------------------------------------------
  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    // Window or fullscreen size changed without a resize event (some browsers on fullscreen switch).
    if (window.innerWidth !== this.sizeW || window.innerHeight !== this.sizeH) this.resize();
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.hud.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
    try {
      this.tick(dt);
    } catch (e) {
      console.error(e);
    }
    this.input.endFrame();
    requestAnimationFrame(() => this.frame());
  }

  private tick(dt: number): void {
    if (this.state === 'loading') return;
    const b = this.battle;
    if (this.state === 'menu' || !b) {
      // Menus: the 3D barracks / hangar / garage with the player's soldier, aircraft or tank.
      this.hud.clear();
      const st = this.ui.stage;
      st.update(dt, this.camera.aspect);
      this.renderer.toneMappingExposure = st.exposure;
      this.renderer.render(st.scene, st.camera);
      return;
    }
    if (this.state === 'playing' && this.input.rawPressed('Escape')) this.pause();
    else if (this.state === 'crate' && this.input.rawPressed('Escape')) this.closeCrate(true);
    else if (this.state === 'map' && (this.input.rawPressed('Escape') || this.input.rawPressed(key('map')))) this.closeMap();
    // Online battles keep running while the pause menu is open (the others are still playing).
    const online = !!b.net && this.state === 'paused';
    if (this.state === 'playing' || this.state === 'deploy' || this.state === 'crate' || this.state === 'map' || online) {
      if (this.state === 'playing') {
        this.player.update(dt, b, this.input);
        const req = this.player.takeRequest();
        if (req?.kind === 'crate') this.openCrate(req.crate);
        else if (req?.kind === 'map') this.openMap();
      }
      b.update(dt);
      this.checkHostGone();
      if (!this.battle) return; // the host left: back on the menu
      if ((this.state === 'playing' || this.state === 'crate' || this.state === 'map') && b.playerDeployed && !b.playerAlive && b.playerDeadAt >= 0 && b.time - b.playerDeadAt > 4 && !b.mission.result) {
        this.respawnAt = b.time + 2;
        this.closeCrate(false);
        this.tmap?.detach();
        this.state = 'deploy';
        this.input.enabled = false;
        this.input.unlock();
        b.stopEngine();
        this.ui.deploy(b, this.respawnAt, false, this.faction);
      }
      if (b.mission.result && !b.awaitingLanding && (this.state as State) !== 'ended' && b.time > 1) {
        this.state = 'ended';
        this.input.enabled = false;
        this.input.unlock();
        b.stopEngine();
        // the battle stands still behind the end screen: so does its sound
        audio.endBattle();
        this.ui.end(b, () => this.startMission(b.scenario, this.faction));
      }
    }
    // Camera when not controlling anything (deploy screen): overview of the objective.
    if (!b.playerDeployed || this.state === 'deploy') {
      const z = b.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
      const t = b.time * 0.05;
      const y = b.world.col.heightAt(z.x, z.z);
      const r = b.scenario.mode === 'aircraft' ? 900 : 90;
      this.camera.position.set(z.x + Math.cos(t) * r, y + (b.scenario.mode === 'aircraft' ? 2600 : 35), z.z + Math.sin(t) * r);
      const ap = b.aircraft.find((a) => a.alive && a.tag === 'bombers');
      this.camera.lookAt(b.scenario.mode === 'aircraft' && ap ? ap.pos : new Vector3(z.x, y, z.z));
      // the overview camera is the listener (and the reference for the soldiers' level of detail)
      audio.setListener(this.camera.position, this.camera.getWorldDirection(new Vector3()));
    }
    if (this.debugView) {
      this.camera.position.set(this.debugView[0], this.debugView[1], this.debugView[2]);
      this.camera.lookAt(this.debugView[3], this.debugView[4], this.debugView[5]);
    }
    const focus = this.debugView ? this.camera.position : b.playerPosition() ?? this.camera.position;
    // Aircraft need a far horizon; infantry need a fine near plane for the weapon and cockpit.
    const air = b.scenario.mode === 'aircraft';
    const near = air ? 0.35 : 0.08, far = air ? 110000 : 24000;
    if (this.camera.near !== near || this.camera.far !== far) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    b.world.update(dt, this.camera.position, b.playerAircraft ? this.camera.position.clone().add(this.camera.getWorldDirection(new Vector3()).multiplyScalar(40)) : focus, far);
    this.renderer.autoClear = true;
    this.renderer.render(b.world.scene, this.camera);
    const s = b.playerSoldier;
    if ((this.state === 'playing' || this.state === 'crate' || this.state === 'map') && s && s.alive && !s.inVehicle && !this.player.thirdPerson && !b.playerGun) {
      // The weapon and arms are lit by the world's own sun, sky and environment; the sun is dimmed when
      // a wall or roof stands between the player's eye and the sun.
      this.vmShadeT -= dt;
      if (this.vmShadeT <= 0) {
        this.vmShadeT = 0.15;
        this.vmShade = b.world.col.raycast(this.camera.position, b.world.sunDir, 120, { opaqueOnly: true }) ? 0 : 1;
      }
      this.player.viewmodel.matchWorld(b.world, this.camera.quaternion, this.vmShade, dt);
      this.player.viewmodel.update(dt, s, this.camera.aspect, this.camera.fov * 0.85);
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.player.viewmodel.scene, this.player.viewmodel.camera);
      this.renderer.autoClear = true;
    }
    if (this.state === 'playing') this.hud.draw(b, this.player, this.camera);
    else this.hud.clear();
  }
}

const game = new Game();
// Debug/test hook (used by automated browser checks; harmless for players).
/** Map acceptance checks (src/game/acceptance.ts): the current battle, or every infantry battle in turn. */
async function checkAll(ids?: string[]): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const list = allScenarios().filter((sc) => sc.mode === 'infantry' && (!ids || ids.includes(sc.id)));
  for (const sc of list) {
    game.startMission(sc, sc.attacker);
    const ready = (): boolean => game.state === 'deploy' && game.battle?.scenario.id === sc.id;
    for (let i = 0; i < 600 && !ready(); i++) await new Promise((r) => setTimeout(r, 100));
    if (ready() && game.battle) results.push(checkBattle(game.battle));
    else results.push({ battle: sc.id, ok: false, issues: ['battle did not load within 60 s'], stats: {} });
  }
  return results;
}
(window as unknown as { __game: unknown }).__game = {
  game, SCENARIOS, allScenarios, Faction, audio,
  check: () => (game.battle ? checkBattle(game.battle) : null), checkAll,
  /** Size and markers of a loaded kit building (for placing it in a map). */
  kit: (id: string) => {
    const a = buildingAsset(id);
    return a && { half: a.half, doors: a.doors.map((d) => [d.x, d.z]), cover: a.cover.length, colliders: a.colliders.length };
  },
};
