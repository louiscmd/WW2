// DOM menus: main menu (with all sections), briefing, deploy (faction/class/vehicle), pause and end screens.
import { audio } from '../core/audio';
import { profile, saveProfile, saveSettings, settings } from '../core/settings';
import { Faction, factionName, findMunition, opponent } from '../sim/ballistics';
import { TANKS } from '../sim/armor';
import { AIRCRAFT, aeroFor, findAircraft, isBomber } from '../sim/flight';
import { CLASS_NAMES, findLoadout, findWeapon, INFANTRY_CLASSES, InfantryClass, WEAPONS } from '../sim/infantry';
import { TERRAINS } from '../sim/terrain';
import { Battle, DeployChoice } from '../game/battle';
import { ScenarioDef, SCENARIOS } from '../game/scenarios';

export interface UiActions {
  startMission(sc: ScenarioDef, faction: Faction): void;
  deploy(choice: DeployChoice): void;
  resume(): void;
  redeploy(): void;
  quitToMenu(): void;
  settingsChanged(): void;
}

type Section = 'play' | 'aircraft' | 'infantry' | 'tanks' | 'multiplayer' | 'missions' | 'vehicles' | 'settings' | 'profile';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Ui {
  private readonly root: HTMLElement;
  private readonly act: UiActions;
  private screen: HTMLElement | null = null;

  constructor(root: HTMLElement, actions: UiActions) {
    this.root = root;
    this.act = actions;
  }

  private mount(html: string, cls = 'screen'): HTMLElement {
    this.clear();
    const el = document.createElement('div');
    el.className = cls;
    el.innerHTML = html;
    this.root.appendChild(el);
    this.screen = el;
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => audio.click()));
    return el;
  }

  clear(): void {
    this.screen?.remove();
    this.screen = null;
  }

  get open(): boolean {
    return this.screen !== null;
  }

  loading(text: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'loading';
    el.textContent = text;
    document.body.appendChild(el);
    return el;
  }

  // ------------------------------------------------------------------------------------------
  mainMenu(section: Section = 'play'): void {
    const items: [Section, string][] = [
      ['play', 'PLAY'], ['aircraft', 'AIRCRAFT'], ['infantry', 'INFANTRY'], ['tanks', 'TANKS'], ['multiplayer', 'MULTIPLAYER'],
      ['missions', 'MISSIONS'], ['vehicles', 'VEHICLES'], ['settings', 'SETTINGS'], ['profile', 'PROFILE'],
    ];
    const el = this.mount(`
      <div class="menu-wrap">
        <div>
          <div class="brand"><h1>WORLD WAR II<span>POLAND 1939</span></h1><p>Wrzesień 1939 · Infantry · Air · Armour</p></div>
          <nav class="main">${items.map(([k, l]) => `<button data-s="${k}" class="${k === section ? 'active' : ''}">${l}</button>`).join('')}</nav>
        </div>
        <section class="panel" id="panel"></section>
      </div>`);
    el.querySelectorAll<HTMLButtonElement>('nav.main button').forEach((b) => b.addEventListener('click', () => this.mainMenu(b.dataset.s as Section)));
    const panel = el.querySelector<HTMLElement>('#panel')!;
    this.section(panel, section);
  }

  private missionCards(list: ScenarioDef[]): string {
    const mode = { infantry: 'Infantry', tank: 'Tanks', aircraft: 'Aircraft' };
    return `<div class="cards">${list.map((s) => `
      <button class="card" data-m="${s.id}">
        <div class="k">${esc(s.title)}</div>
        <div class="s">${esc(s.subtitle)}</div>
        <div class="d"><span class="tag">${mode[s.mode]}</span><span class="tag">${esc(s.date)}</span></div>
      </button>`).join('')}</div>`;
  }

  private bindMissionCards(panel: HTMLElement): void {
    panel.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => {
      const sc = SCENARIOS.find((s) => s.id === b.dataset.m)!;
      this.briefing(sc);
    }));
  }

  private section(panel: HTMLElement, s: Section): void {
    if (s === 'play') {
      panel.innerHTML = `<h2>Campaign: September 1939</h2><p class="muted">Choose an operation. Each one can be played from the Polish or the German side against AI.</p>${this.missionCards(SCENARIOS)}`;
      this.bindMissionCards(panel);
    } else if (s === 'infantry' || s === 'tanks' || s === 'aircraft') {
      const mode = s === 'infantry' ? 'infantry' : s === 'tanks' ? 'tank' : 'aircraft';
      const text = {
        infantry: 'First-person infantry combat with ballistic bullets, material penetration, wounds and bleeding, suppression and seven classes.',
        tank: 'Tank combat with angle-dependent armour penetration, ricochets, module and crew damage, gunner/driver/commander views.',
        aircraft: 'Flight with a six-degree-of-freedom model calibrated from each aircraft’s real performance, cockpit and external cameras.',
      }[mode];
      panel.innerHTML = `<h2>${s.toUpperCase()}</h2><p class="muted">${text}</p>${this.missionCards(SCENARIOS.filter((x) => x.mode === mode))}`;
      this.bindMissionCards(panel);
    } else if (s === 'missions') {
      panel.innerHTML = `<h2>Missions</h2>${SCENARIOS.map((sc) => `
        <h3>${esc(sc.title)} — ${esc(sc.subtitle)}</h3>
        <p><span class="tag">${esc(sc.date)}</span><span class="tag">${sc.mode}</span><span class="tag">Attacker: ${factionName(sc.attacker)}</span></p>
        <p class="muted">${esc(sc.historical)}</p>
        <button class="btn secondary" data-m="${sc.id}">Briefing</button>`).join('')}`;
      this.bindMissionCards(panel);
    } else if (s === 'multiplayer') {
      panel.innerHTML = `<h2>Multiplayer</h2>
        <p><span class="tag red">Not available yet</span></p>
        <p>Online play is not implemented in this build, and nothing on this screen pretends otherwise. The game currently runs single-player against AI only.</p>
        <h3>What is ready for it</h3>
        <ul class="muted">
          <li>The simulation (ballistics, flight model, armour, objectives) is pure TypeScript with no rendering, so a Node.js server can run it authoritatively.</li>
          <li>All damage and objective decisions go through one battle context, the place a server would own.</li>
        </ul>
        <h3>Planned path</h3>
        <ol class="muted">
          <li>Local two-player test over WebSocket on your network (server-authoritative).</li>
          <li>Accounts and profiles (email/password or Google sign-in) backed by PostgreSQL.</li>
          <li>Friends, parties and invitations, then public servers and multi-crew vehicles.</li>
          <li>Voice chat via WebRTC.</li>
        </ol>`;
    } else if (s === 'vehicles') {
      this.vehicles(panel);
    } else if (s === 'settings') {
      this.settingsForm(panel);
    } else if (s === 'profile') {
      panel.innerHTML = `<h2>Profile</h2>
        <p><span class="tag">Local profile</span> <span class="muted">Stored in this browser only. Online accounts are not implemented yet.</span></p>
        <div class="form">
          <label for="cs">Callsign</label><input type="text" id="cs" maxlength="20" value="${esc(profile.callsign)}">
        </div>
        <table class="stats" style="max-width:520px;margin-top:20px">
          <tr><th>Kills</th><td>${profile.kills}</td></tr>
          <tr><th>Aircraft shot down</th><td>${profile.aircraftKills}</td></tr>
          <tr><th>Tanks knocked out</th><td>${profile.tankKills}</td></tr>
          <tr><th>Deaths</th><td>${profile.deaths}</td></tr>
          <tr><th>Missions won / played</th><td>${profile.missionsWon} / ${profile.missionsPlayed}</td></tr>
        </table>`;
      panel.querySelector<HTMLInputElement>('#cs')!.addEventListener('change', (e) => {
        profile.callsign = (e.target as HTMLInputElement).value.trim().slice(0, 20) || 'Kapral';
        saveProfile();
      });
    }
  }

  private vehicles(panel: HTMLElement): void {
    const air = AIRCRAFT.map((a) => {
      const ae = aeroFor(a);
      return `<tr><td>${esc(a.name)}</td><td>${factionName(a.side)}</td><td>${a.role}</td><td>${a.maxSpeedKmh} @ ${a.maxSpeedAltitude} m</td>
        <td>${Math.round(a.maxTakeoffMass / a.wingArea)} kg/m²</td><td>${a.crew}</td><td>${a.guns.length + a.gunners.length}</td><td>${ae.cd0.toFixed(3)}</td></tr>`;
    }).join('');
    const tanks = TANKS.map((t) => `<tr><td>${esc(t.name)}</td><td>${factionName(t.side)}</td><td>${t.massT} t</td><td>${t.maxRoadKmh} km/h</td>
      <td>${t.armor.hullFront} / ${t.armor.hullSide} mm</td><td>${esc(t.gunName ?? findWeapon(t.mg).name)}</td>
      <td>${t.ammo.length ? Math.round(findMunition(t.ammo[0].munition).penetrationMm) + ' mm' : '—'}</td></tr>`).join('');
    const weapons = WEAPONS.filter((w) => w.category !== 'aircraftGun' && w.category !== 'tankGun').map((w) => `<tr><td>${esc(w.name)}</td><td>${factionName(w.side)}</td>
      <td>${w.category}</td><td>${w.mode}</td><td>${w.muzzleVelocity} m/s</td><td>${w.rpm}</td><td>${w.magazine}</td></tr>`).join('');
    panel.innerHTML = `<h2>Vehicles &amp; Weapons</h2>
      <p class="muted">Figures are approximate public-source values used by the simulation. Drag coefficients are derived automatically from each aircraft’s historical top speed.</p>
      <h3>Aircraft</h3><table class="stats"><tr><th>Type</th><th>Side</th><th>Role</th><th>Top speed</th><th>Wing loading</th><th>Crew</th><th>Guns</th><th>Cd0</th></tr>${air}</table>
      <h3>Armour</h3><table class="stats"><tr><th>Type</th><th>Side</th><th>Mass</th><th>Road speed</th><th>Armour front/side</th><th>Main armament</th><th>Pen. (muzzle)</th></tr>${tanks}</table>
      <h3>Infantry weapons</h3><table class="stats"><tr><th>Weapon</th><th>Side</th><th>Type</th><th>Action</th><th>Muzzle vel.</th><th>RPM</th><th>Mag</th></tr>${weapons}</table>`;
  }

  private settingsForm(panel: HTMLElement): void {
    panel.innerHTML = `<h2>Settings</h2>
      <div class="form">
        <label for="sens">Mouse sensitivity</label><input id="sens" type="range" min="0.03" max="0.5" step="0.01" value="${settings.sensitivity}">
        <label for="inv">Invert mouse Y</label><input id="inv" type="checkbox" ${settings.invertY ? 'checked' : ''}>
        <label for="fov">Field of view</label><input id="fov" type="range" min="60" max="100" step="1" value="${settings.fov}">
        <label for="vol">Master volume</label><input id="vol" type="range" min="0" max="1" step="0.05" value="${settings.volume}">
        <label for="real">Realism</label><select id="real">
          <option value="arcade">Arcade — markers, flight assists, no friendly fire</option>
          <option value="realistic">Realistic — recommended</option>
          <option value="simulator">Simulator — no markers or crosshair, manual trim, no assists</option></select>
        <label for="q">Graphics quality</label><select id="q"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
        <label for="fps">Show FPS</label><input id="fps" type="checkbox" ${settings.showFps ? 'checked' : ''}>
      </div>`;
    panel.querySelector<HTMLSelectElement>('#real')!.value = settings.realism;
    panel.querySelector<HTMLSelectElement>('#q')!.value = settings.quality;
    const bind = (id: string, fn: (el: HTMLInputElement & HTMLSelectElement) => void): void => {
      const el = panel.querySelector<HTMLInputElement & HTMLSelectElement>(`#${id}`)!;
      el.addEventListener('input', () => {
        fn(el);
        saveSettings();
        this.act.settingsChanged();
      });
    };
    bind('sens', (e) => (settings.sensitivity = Number(e.value)));
    bind('inv', (e) => (settings.invertY = e.checked));
    bind('fov', (e) => (settings.fov = Number(e.value)));
    bind('vol', (e) => (settings.volume = Number(e.value)));
    bind('real', (e) => (settings.realism = e.value as typeof settings.realism));
    bind('q', (e) => (settings.quality = e.value as typeof settings.quality));
    bind('fps', (e) => (settings.showFps = e.checked));
  }

  // ------------------------------------------------------------------------------------------
  briefing(sc: ScenarioDef): void {
    let faction = sc.playable[0];
    const render = (): void => {
      const objectives = sc.mode === 'aircraft'
        ? faction === Faction.Poland
          ? ['Intercept the bomber formation before the target.', 'Shoot down at least four bombers.', 'Do not let three bombers release over the railway junction.']
          : ['Escort the bombers to the railway junction.', 'Three bombers must complete their bomb run.', 'Keep the Polish P.11c fighters off the bombers.']
        : sc.zones.map((z, i) => `${i + 1}. ${faction === sc.attacker ? 'Capture' : 'Hold'} ${z.name}`);
      const el = this.mount(`
        <div class="briefing">
          <div class="doc">
            <h2>${esc(sc.title.toUpperCase())}</h2>
            <div class="date">${esc(sc.date)} · ${esc(sc.subtitle)}</div>
            <p>${esc(sc.briefing[faction])}</p>
            <h3 style="font-family:var(--stencil);font-weight:400;letter-spacing:.08em">Objectives</h3>
            <ol>${objectives.map((o) => `<li>${esc(o.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol>
            <p><b>${faction === sc.attacker ? 'You are attacking.' : 'You are defending.'}</b> Time limit ${Math.round(sc.timeLimitS / 60)} minutes.</p>
            <div class="hist">${esc(sc.historical)}</div>
          </div>
          <div class="side">
            <div class="faction-pick">${sc.playable.map((f) => `<button class="card ${f === faction ? 'selected' : ''}" data-f="${f}"><div class="k">${f === Faction.Poland ? 'WOJSKO POLSKIE' : 'WEHRMACHT'}</div><div class="s">${factionName(f)}</div></button>`).join('')}</div>
            <canvas id="map" width="360" height="300"></canvas>
            <div class="row" style="margin-top:4px"><button class="btn" id="go">Continue</button><button class="btn secondary" id="back">Back</button></div>
          </div>
        </div>`, 'screen solid');
      el.querySelectorAll<HTMLButtonElement>('[data-f]').forEach((b) => b.addEventListener('click', () => {
        faction = Number(b.dataset.f) as Faction;
        render();
      }));
      el.querySelector('#go')!.addEventListener('click', () => {
        audio.init();
        this.act.startMission(sc, faction);
      });
      el.querySelector('#back')!.addEventListener('click', () => this.mainMenu('play'));
      this.drawMap(el.querySelector<HTMLCanvasElement>('#map')!, sc, faction);
    };
    render();
  }

  private drawMap(c: HTMLCanvasElement, sc: ScenarioDef, faction: Faction): void {
    const g = c.getContext('2d')!;
    const t = TERRAINS[sc.map];
    const W = c.width, H = c.height;
    const img = g.createImageData(W, H);
    const sx = (t.maxX - t.minX) / W, sz = (t.maxZ - t.minZ) / H;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const wx = t.minX + x * sx, wz = t.minZ + y * sz;
        const h = t.height(wx, wz);
        const i = (y * W + x) * 4;
        if (h < t.waterLevel) {
          img.data[i] = 52; img.data[i + 1] = 70; img.data[i + 2] = 78;
        } else {
          const f = t.forest(wx, wz) > 0.35;
          const k = 0.85 + Math.min(0.3, (h - t.waterLevel) / (sc.map === 'countryside' ? 300 : 30));
          img.data[i] = (f ? 70 : 150) * k; img.data[i + 1] = (f ? 84 : 140) * k; img.data[i + 2] = (f ? 50 : 100) * k;
        }
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const px = (x: number): number => (x - t.minX) / sx, pz = (z: number): number => (z - t.minZ) / sz;
    g.font = 'bold 11px Courier New';
    sc.zones.forEach((z, i) => {
      g.strokeStyle = '#b3262b';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(px(z.x), pz(z.z), Math.max(5, z.radius / sx), 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#f1e8cf';
      g.fillText(`${i + 1} ${z.name}`, px(z.x) + 8, pz(z.z) - 6);
    });
    g.fillStyle = faction === sc.attacker ? '#f1e8cf' : '#c7c7c7';
    g.fillText('N ↑', W - 30, 16);
    void opponent;
  }

  // ------------------------------------------------------------------------------------------
  deploy(b: Battle, respawnAt: number, firstDeploy: boolean, faction: Faction): void {
    const sc = b.scenario;
    let cls = b.lastDeploy?.cls ?? InfantryClass.Rifleman;
    let vehicle = b.lastDeploy?.vehicle ?? (sc.mode === 'tank' ? (faction === Faction.Poland ? '7tp' : 'pz2c') : sc.mode === 'aircraft' ? Battle.aircraftChoices(faction)[0] : undefined);
    let airStart = b.lastDeploy?.airStart ?? false;
    const render = (): void => {
      let cards = '';
      let detail = '';
      if (sc.mode === 'infantry') {
        cards = INFANTRY_CLASSES.map((c) => {
          const l = findLoadout(faction, c);
          return `<button class="card ${c === cls ? 'selected' : ''}" data-c="${c}"><div class="k">${CLASS_NAMES[c]}</div><div class="s">${esc(findWeapon(l.primary).name)}${l.secondary ? ' + ' + esc(findWeapon(l.secondary).name) : ''}</div></button>`;
        }).join('');
        const l = findLoadout(faction, cls);
        const w = findWeapon(l.primary);
        detail = `<div class="k" style="font-family:var(--stencil);font-size:20px;letter-spacing:.08em">${CLASS_NAMES[cls]}</div>
          <p>${esc(l.notes)}</p>
          <p><b>${esc(w.name)}</b><br>${w.mode === 'bolt' ? 'Bolt action' : w.mode === 'auto' ? 'Automatic' : w.mode === 'semi' ? 'Semi-automatic' : 'Single shot'} · ${w.magazine} rounds · ${w.muzzleVelocity} m/s<br>
          ${esc(findMunition(w.munition).name)}</p>
          ${l.secondary ? `<p><b>${esc(findWeapon(l.secondary).name)}</b></p>` : ''}
          <p class="muted">Bandages ${l.bandages}${l.medKits ? ` · Medical kits ${l.medKits}` : ''}${l.repairKits ? ` · Repair kits ${l.repairKits}` : ''}</p>`;
      } else if (sc.mode === 'tank') {
        cards = TANKS.filter((t) => t.side === faction).map((t) => `<button class="card ${t.id === vehicle ? 'selected' : ''}" data-v="${t.id}"><div class="k">${esc(t.name)}</div><div class="s">${t.massT} t · ${t.armor.hullFront} mm front · ${esc(t.gunName ?? 'MG only')}</div></button>`).join('');
        const t = TANKS.find((x) => x.id === vehicle)!;
        detail = `<div class="k" style="font-family:var(--stencil);font-size:20px">${esc(t.name)}</div><p>${esc(t.note)}</p>
          <p>Crew ${t.crew.length}: ${t.crew.join(', ')}<br>Road speed ${t.maxRoadKmh} km/h<br>Armour ${t.armor.hullFront}/${t.armor.hullSide}/${t.armor.hullRear} mm (front/side/rear)</p>
          ${t.ammo.map((a) => `<p class="muted">${esc(findMunition(a.munition).name)} × ${a.count}</p>`).join('')}`;
      } else {
        cards = Battle.aircraftChoices(faction).map((id) => {
          const a = findAircraft(id);
          return `<button class="card ${id === vehicle ? 'selected' : ''}" data-v="${id}"><div class="k">${esc(a.name)}</div><div class="s">${a.maxSpeedKmh} km/h · ${a.crew} crew${isBomber(a) ? ' · bombs' : ''}</div></button>`;
        }).join('');
        const a = findAircraft(vehicle!);
        detail = `<div class="k" style="font-family:var(--stencil);font-size:20px">${esc(a.name)}</div><p>${esc(a.note)}</p>
          <p>Wing loading ${Math.round(a.maxTakeoffMass / a.wingArea)} kg/m² · ${a.engines} × ${Math.round(a.powerKwPerEngine * 1.341)} hp</p>
          <p class="muted">${a.guns.map((g) => esc(findWeapon(g.weapon).name)).join(', ') || 'No fixed guns'}${a.gunners.length ? ` · ${a.gunners.length} gunner position(s), AI-crewed` : ''}</p>
          ${sc.mode === 'aircraft' ? `<div class="faction-pick"><button class="card ${!airStart ? 'selected' : ''}" data-a="0"><div class="k">RUNWAY</div><div class="s">Cold start, take off yourself</div></button><button class="card ${airStart ? 'selected' : ''}" data-a="1"><div class="k">AIR START</div><div class="s">Optional: 1 800 m</div></button></div>` : ''}`;
      }
      const wait = Math.max(0, respawnAt - b.time);
      const el = this.mount(`
        <div class="deploy">
          <div class="head"><div><h2 style="font-family:var(--stencil);font-weight:400;letter-spacing:.1em;font-size:30px;margin:0">${firstDeploy ? 'Deployment' : 'Reinforcements'}</h2>
          <div class="muted">${esc(sc.title)} · ${factionName(faction)} · Tickets ${b.mission.tickets[faction]}</div></div>
          <div class="respawn" id="rs">${wait > 0 ? `Ready in ${Math.ceil(wait)} s` : ''}</div></div>
          <div class="loadout"><div class="cards" style="margin-top:0">${cards}</div><div class="detail">${detail}
            <div class="row"><button class="btn" id="dep">Deploy</button>${firstDeploy ? '' : '<button class="btn secondary" id="menu">Quit</button>'}</div></div></div>
        </div>`, 'screen solid');
      el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((x) => x.addEventListener('click', () => { cls = Number(x.dataset.c) as InfantryClass; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.addEventListener('click', () => { vehicle = x.dataset.v; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => x.addEventListener('click', () => { airStart = x.dataset.a === '1'; render(); }));
      const dep = el.querySelector<HTMLButtonElement>('#dep')!;
      const tick = (): void => {
        const left = respawnAt - b.time;
        const rs = el.querySelector('#rs');
        if (rs) rs.textContent = left > 0 ? `Ready in ${Math.ceil(left)} s` : '';
        dep.disabled = left > 0;
        dep.style.opacity = left > 0 ? '0.5' : '1';
        if (left > 0 && el.isConnected) window.setTimeout(tick, 200);
      };
      tick();
      dep.addEventListener('click', () => {
        if (respawnAt - b.time > 0) return;
        audio.init();
        this.act.deploy({ faction, cls, vehicle, airStart });
      });
      el.querySelector('#menu')?.addEventListener('click', () => this.act.quitToMenu());
    };
    render();
  }

  pause(): void {
    const el = this.mount(`
      <div class="center">
        <h1>PAUSED</h1>
        <div class="row" style="justify-content:center">
          <button class="btn" id="r">Resume</button><button class="btn secondary" id="d">Redeploy</button><button class="btn secondary" id="s">Settings</button><button class="btn secondary" id="q">Quit to menu</button>
        </div>
        <div class="keys">
          <div><h4>Infantry</h4><kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint<br><kbd>LMB</kbd> fire · <kbd>RMB</kbd> aim down sights<br><kbd>R</kbd> reload · <kbd>C</kbd> crouch · <kbd>Space</kbd> jump<br><kbd>1</kbd>/<kbd>2</kbd> weapons · <kbd>B</kbd> bandage<br><kbd>H</kbd> treat comrade / repair · <kbd>F</kbd> enter vehicle<br><kbd>V</kbd> third person</div>
          <div><h4>Tank</h4><kbd>W</kbd>/<kbd>S</kbd> throttle · <kbd>A</kbd>/<kbd>D</kbd> steer<br>Mouse aims the turret<br><kbd>LMB</kbd> main gun · <kbd>Space</kbd> MG<br><kbd>RMB</kbd> gunner sight<br><kbd>1</kbd>/<kbd>2</kbd> AP / HE · <kbd>C</kbd> camera<br><kbd>F</kbd> dismount</div>
          <div><h4>Aircraft</h4><kbd>S</kbd>/<kbd>W</kbd> pitch up/down · <kbd>A</kbd>/<kbd>D</kbd> roll<br><kbd>Q</kbd>/<kbd>E</kbd> rudder · mouse = stick<br><kbd>Shift</kbd>/<kbd>Ctrl</kbd> throttle<br><kbd>LMB</kbd>/<kbd>Space</kbd> guns · <kbd>B</kbd> bomb<br><kbd>G</kbd> gear · <kbd>V</kbd> flaps · <kbd>X</kbd> brakes<br><kbd>C</kbd> camera · <kbd>RMB</kbd> look around</div>
        </div>
      </div>`, 'screen');
    el.querySelector('#r')!.addEventListener('click', () => this.act.resume());
    el.querySelector('#d')!.addEventListener('click', () => this.act.redeploy());
    el.querySelector('#q')!.addEventListener('click', () => this.act.quitToMenu());
    el.querySelector('#s')!.addEventListener('click', () => {
      const p = this.mount(`<div class="menu-wrap"><div></div><section class="panel" id="panel"></section></div>`);
      const panel = p.querySelector<HTMLElement>('#panel')!;
      this.settingsForm(panel);
      const back = document.createElement('div');
      back.className = 'row';
      back.innerHTML = '<button class="btn">Back</button>';
      back.querySelector('button')!.addEventListener('click', () => this.pause());
      panel.appendChild(back);
    });
  }

  end(b: Battle, onAgain: () => void): void {
    const r = b.mission.result!;
    const won = r.winner === b.playerFaction;
    const acc = b.stats.shots ? Math.round((b.stats.kills / b.stats.shots) * 100) : 0;
    const el = this.mount(`
      <div class="center">
        <h1 class="${won ? 'victory' : 'defeat'}">${won ? 'VICTORY' : 'DEFEAT'}</h1>
        <p>${esc(factionName(r.winner))} won: ${esc(r.reason)}</p>
        <table class="stats" style="max-width:420px;margin:20px auto">
          <tr><th>Your kills</th><td>${b.stats.kills}</td></tr><tr><th>Deaths</th><td>${b.stats.deaths}</td></tr>
          <tr><th>Shots fired</th><td>${b.stats.shots}</td></tr><tr><th>Kills per shot</th><td>${acc}%</td></tr>
          <tr><th>Mission time</th><td>${Math.floor(b.mission.elapsed / 60)} min ${Math.round(b.mission.elapsed % 60)} s</td></tr>
        </table>
        <div class="row" style="justify-content:center"><button class="btn" id="a">Play again</button><button class="btn secondary" id="m">Main menu</button></div>
      </div>`, 'screen');
    el.querySelector('#a')!.addEventListener('click', onAgain);
    el.querySelector('#m')!.addEventListener('click', () => this.act.quitToMenu());
  }
}
