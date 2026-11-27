// DOM menus: main menu (with all sections), briefing, deploy (faction/class/vehicle), pause and end screens.
import { audio } from '../core/audio';
import {
  Action, ACTION_GROUPS, ACTION_LABELS, applyRealismPreset, bindingConflicts, codeName, DEFAULT_BINDINGS, key, profile, REALISM_PRESETS, saveProfile, saveSettings, settings,
} from '../core/settings';
import { Faction, factionName, findMunition, opponent } from '../sim/ballistics';
import { TANKS } from '../sim/armor';
import { AIRCRAFT, aeroFor, findAircraft, isBomber } from '../sim/flight';
import { CLASS_NAMES, crateOptions, findGrenade, findLoadout, findWeapon, INFANTRY_CLASSES, InfantryClass, WEAPONS } from '../sim/infantry';
import type { EquipChoice, Soldier } from '../entities/soldier';
import { TacticalMap } from './tacticalMap';
import { CAMPAIGN_TITLE, CHARACTERS, CampaignMission, completed, findMission, isUnlocked, markCompleted, MISSIONS } from '../game/campaign';
import { keyName } from '../core/settings';
import { TERRAINS } from '../sim/terrain';
import { Battle, DeployChoice, SpawnState } from '../game/battle';
import { ScenarioDef, SCENARIOS } from '../game/scenarios';

export interface UiActions {
  startMission(sc: ScenarioDef, faction: Faction): void;
  deploy(choice: DeployChoice): void;
  resume(): void;
  redeploy(): void;
  quitToMenu(): void;
  settingsChanged(): void;
}

type Section = 'story' | 'play' | 'aircraft' | 'infantry' | 'tanks' | 'multiplayer' | 'missions' | 'vehicles' | 'settings' | 'profile';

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
  mainMenu(section: Section = 'story'): void {
    const items: [Section, string][] = [
      ['story', 'STORY MODE'], ['play', 'PLAY'], ['aircraft', 'AIRCRAFT'], ['infantry', 'INFANTRY'], ['tanks', 'TANKS'], ['multiplayer', 'MULTIPLAYER'],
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
    if (s === 'story') {
      this.storyPanel(panel);
    } else if (s === 'play') {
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
    const ro = settings.realismOptions;
    const modified = JSON.stringify(ro) !== JSON.stringify(REALISM_PRESETS[settings.realism]);
    const opt = (v: string, label: string): string => `<option value="${v}">${label}</option>`;
    panel.innerHTML = `<h2>Settings</h2>
      <div class="tabs"><button class="tab active" data-tab="general">General</button><button class="tab" data-tab="realism">Realism</button><button class="tab" data-tab="keys">Key bindings</button></div>
      <div data-pane="general">
        <h3>Controls</h3>
        <div class="form">
          <label for="sens">Mouse sensitivity</label><input id="sens" type="range" min="0.03" max="0.5" step="0.01" value="${settings.sensitivity}">
          <label for="inv">Invert mouse Y</label><input id="inv" type="checkbox" ${settings.invertY ? 'checked' : ''}>
          <label for="fov">Field of view</label><input id="fov" type="range" min="60" max="100" step="1" value="${settings.fov}">
          <label for="crt">Crouch</label><select id="crt">${opt('toggle', 'Toggle (press once)')}${opt('hold', 'Hold')}</select>
          <label for="fs">Fullscreen while playing</label><input id="fs" type="checkbox" ${settings.fullscreen ? 'checked' : ''}>
        </div>
        <p class="muted small">Fullscreen also locks the keyboard in Chrome and Edge, so Ctrl+W (crouch + forward) cannot close the tab. In a window, browsers reserve Ctrl+W: rebind crouch or use C.</p>
        <h3>Graphics and sound</h3>
        <div class="form">
          <label for="q">Graphics quality</label><select id="q">${opt('low', 'Low')}${opt('medium', 'Medium')}${opt('high', 'High')}${opt('ultra', 'Ultra')}</select>
          <label for="vol">Master volume</label><input id="vol" type="range" min="0" max="1" step="0.05" value="${settings.volume}">
          <label for="fps">Show FPS</label><input id="fps" type="checkbox" ${settings.showFps ? 'checked' : ''}>
        </div>
        <h3>Battle size</h3>
        <div class="form">
          <label for="ai">AI density</label><select id="ai">${opt('low', 'Low (x0.6)')}${opt('medium', 'Medium (x1)')}${opt('high', 'High (x1.6)')}${opt('ultra', 'Ultra (x2.4)')}</select>
        </div>
        <p class="muted small">Number of AI soldiers on each side. Applies from the next mission. Higher values need a faster processor.</p>
      </div>
      <div data-pane="realism" class="hidden">
        <div class="form">
          <label for="real">Preset</label><select id="real">${opt('arcade', 'Arcade')}${opt('realistic', 'Realistic (recommended)')}${opt('simulator', 'Simulator')}</select>
        </div>
        <p class="muted small">${modified ? 'Options changed from the preset. Choosing a preset resets them.' : 'Choosing a preset sets all options below; you can then change any of them.'}</p>
        <div class="form">
          <label for="em">Enemy markers</label><select id="em">${opt('all', 'All enemies')}${opt('detected', 'Only seen or reported')}${opt('none', 'None')}</select>
          <label for="fm">Friendly markers</label><input id="fm" type="checkbox" ${ro.friendlyMarkers ? 'checked' : ''}>
          <label for="ch">Crosshair</label><input id="ch" type="checkbox" ${ro.crosshair ? 'checked' : ''}>
          <label for="fa">Flight assists</label><select id="fa">${opt('full', 'Full')}${opt('partial', 'Partial')}${opt('none', 'None')}</select>
          <label for="dm">Damage to you</label><select id="dm">${opt('forgiving', 'Forgiving (slow bleeding)')}${opt('component', 'Component (normal)')}${opt('severe', 'Severe (fast bleeding)')}</select>
          <label for="ar">Tank gun auto-ranging</label><input id="ar" type="checkbox" ${ro.autoRange ? 'checked' : ''}>
        </div>
      </div>
      <div data-pane="keys" class="hidden" id="keys"></div>`;
    panel.querySelector<HTMLSelectElement>('#real')!.value = settings.realism;
    panel.querySelector<HTMLSelectElement>('#q')!.value = settings.quality;
    panel.querySelector<HTMLSelectElement>('#ai')!.value = settings.aiDensity;
    panel.querySelector<HTMLSelectElement>('#crt')!.value = settings.crouchToggle ? 'toggle' : 'hold';
    panel.querySelector<HTMLSelectElement>('#em')!.value = ro.enemyMarkers;
    panel.querySelector<HTMLSelectElement>('#fa')!.value = ro.flightAssists;
    panel.querySelector<HTMLSelectElement>('#dm')!.value = ro.damage;
    const bind = (id: string, fn: (el: HTMLInputElement & HTMLSelectElement) => void): void => {
      const el = panel.querySelector<HTMLInputElement & HTMLSelectElement>(`#${id}`)!;
      const evt = el.tagName === 'SELECT' || (el as HTMLInputElement).getAttribute('type') === 'checkbox' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        fn(el);
        saveSettings();
        this.act.settingsChanged();
      });
    };
    bind('sens', (e) => (settings.sensitivity = Number(e.value)));
    bind('inv', (e) => (settings.invertY = e.checked));
    bind('fov', (e) => (settings.fov = Number(e.value)));
    bind('crt', (e) => (settings.crouchToggle = e.value === 'toggle'));
    bind('fs', (e) => (settings.fullscreen = e.checked));
    bind('vol', (e) => (settings.volume = Number(e.value)));
    bind('q', (e) => (settings.quality = e.value as typeof settings.quality));
    bind('fps', (e) => (settings.showFps = e.checked));
    bind('ai', (e) => (settings.aiDensity = e.value as typeof settings.aiDensity));
    bind('real', (e) => {
      applyRealismPreset(e.value as typeof settings.realism);
      this.settingsForm(panel);
      panel.querySelector<HTMLButtonElement>('[data-tab="realism"]')?.click();
    });
    bind('em', (e) => (ro.enemyMarkers = e.value as typeof ro.enemyMarkers));
    bind('fm', (e) => (ro.friendlyMarkers = e.checked));
    bind('ch', (e) => (ro.crosshair = e.checked));
    bind('fa', (e) => (ro.flightAssists = e.value as typeof ro.flightAssists));
    bind('dm', (e) => (ro.damage = e.value as typeof ro.damage));
    bind('ar', (e) => (ro.autoRange = e.checked));
    panel.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((t) => t.addEventListener('click', () => {
      panel.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === t));
      panel.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== t.dataset.tab));
    }));
    this.keyBindings(panel.querySelector<HTMLElement>('#keys')!);
  }

  /** Key binding table: click a key, press the new one (Esc cancels). Conflicts are flagged. */
  private keyBindings(box: HTMLElement): void {
    let waiting: Action | null = null;
    const render = (): void => {
      const conflicts = bindingConflicts();
      const bad = new Set(conflicts.flatMap((c) => c.actions));
      box.innerHTML = `
        <p class="muted small">Click a key, then press the new key or mouse button. Esc cancels. A key may be shared between infantry, tank and aircraft controls, but not inside one of them.</p>
        ${conflicts.length ? `<p class="warn small">Conflicts: ${conflicts.map((c) => `${c.group}: ${esc(codeName(c.key))} is used by ${c.actions.map((a) => esc(ACTION_LABELS[a])).join(' and ')}`).join('; ')}</p>` : ''}
        <div class="keys-grid">${ACTION_GROUPS.map((g) => `<div><h3>${g.name}</h3><table class="stats binds">${g.actions.map((a) => `
          <tr><th>${esc(ACTION_LABELS[a])}</th><td><button class="keycap ${bad.has(a) ? 'conflict' : ''} ${waiting === a ? 'waiting' : ''}" data-act="${a}">${waiting === a ? 'Press a key…' : esc(codeName(key(a)))}</button></td></tr>`).join('')}</table></div>`).join('')}</div>
        <div class="row"><button class="btn secondary" id="kreset">Reset all to defaults</button></div>`;
      box.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        waiting = b.dataset.act as Action;
        render();
      }));
      box.querySelector('#kreset')!.addEventListener('click', () => {
        settings.bindings = { ...DEFAULT_BINDINGS };
        saveSettings();
        render();
      });
    };
    const capture = (code: string, ev: Event): void => {
      if (!waiting || !box.isConnected) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (code !== 'Escape') {
        settings.bindings = { ...settings.bindings, [waiting]: code };
        saveSettings();
      }
      waiting = null;
      render();
    };
    const onKey = (e: KeyboardEvent): void => capture(e.code, e);
    const onMouse = (e: MouseEvent): void => {
      if (waiting && e.button !== 0) capture(`Mouse${e.button}`, e);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    // Listeners go away with the panel.
    const obs = new MutationObserver(() => {
      if (!box.isConnected) {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('mousedown', onMouse, true);
        obs.disconnect();
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    render();
  }

  // ------------------------------------------------------------------------------------------
  // Story mode
  // ------------------------------------------------------------------------------------------
  private storyPanel(panel: HTMLElement): void {
    const done = completed();
    panel.innerHTML = `<h2>Story Mode</h2>
      <div class="story-head"><div><div class="story-title">${esc(CAMPAIGN_TITLE)}</div>
        <p class="muted">Seven missions from the first morning to the last battle, played from the Polish side. The people are fictional; dates, places and events in the historical notes are real. Missions that invent an action say so.</p></div>
        <div class="story-progress"><b>${done.length}</b> / ${MISSIONS.length}<span>completed</span></div></div>
      <ol class="timeline">${MISSIONS.map((m, i) => {
        const open = isUnlocked(i), fin = done.includes(m.id);
        return `<li class="${open ? '' : 'locked'} ${fin ? 'done' : ''}"><button class="tl" data-story="${m.id}" ${open ? '' : 'disabled'}>
          <span class="num">${i + 1}</span><span class="tt"><b>${esc(m.title)}</b><span class="muted">${esc(m.date)} · ${esc(m.place)}</span></span>
          <span class="st">${fin ? 'Completed' : open ? 'Available' : 'Locked'}${m.dramatised.startsWith('Dramatised') ? ' · <span class="tag">Dramatised</span>' : ''}</span></button></li>`;
      }).join('')}</ol>
      <h3>Characters</h3>
      <div class="roster">${Object.values(CHARACTERS).map((c) => `<div class="person"><div class="badge">${esc(c.name.split(' ').slice(-1)[0][0])}</div><div><b>${esc(c.name)}</b><div class="muted">${esc(c.role)}</div><div class="small">${esc(c.bio)}</div></div></div>`).join('')}</div>
      <p class="muted small">All characters are fictional.</p>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-story]').forEach((b) => b.addEventListener('click', () => this.storyBriefing(findMission(b.dataset.story!)!)));
  }

  storyBriefing(m: CampaignMission): void {
    const idx = MISSIONS.indexOf(m);
    const el = this.mount(`
      <div class="briefing">
        <div class="doc">
          <div class="date">Mission ${idx + 1} of ${MISSIONS.length} · ${esc(m.date)} · ${esc(m.place)}</div>
          <h2>${esc(m.title.toUpperCase())}</h2>
          ${m.intro.map((l) => `<p class="line"><b>${esc(CHARACTERS[l.who]?.name ?? l.who)}</b> <span class="role">(${esc(CHARACTERS[l.who]?.role ?? '')})</span><br>${esc(l.text)}</p>`).join('')}
          <h3 style="font-family:var(--stencil);font-weight:400;letter-spacing:.08em">Objectives</h3>
          <ol>${this.objectiveList(m.scenario, m.faction).map((o) => `<li>${esc(o)}</li>`).join('')}</ol>
          <div class="hist"><b>Historical background.</b> ${esc(m.history)}</div>
          <div class="dramatised">${esc(m.dramatised)}</div>
        </div>
        <div class="side">
          <canvas id="map" width="360" height="300"></canvas>
          <p class="muted small">${m.scenario.mode === 'aircraft' ? 'Aircraft mission' : m.scenario.mode === 'tank' ? 'Tank mission' : 'Infantry mission'} · ${Math.round(m.scenario.timeLimitS / 60)} minutes · ${m.scenario.attacker === m.faction ? 'you attack' : 'you defend'}</p>
          <div class="row" style="margin-top:4px"><button class="btn" id="go">Begin mission</button><button class="btn secondary" id="back">Back</button></div>
        </div>
      </div>`, 'screen solid');
    el.querySelector('#go')!.addEventListener('click', () => {
      audio.init();
      this.act.startMission(m.scenario, m.faction);
    });
    el.querySelector('#back')!.addEventListener('click', () => this.mainMenu('story'));
    this.drawMap(el.querySelector<HTMLCanvasElement>('#map')!, m.scenario, m.faction);
  }

  private objectiveList(sc: ScenarioDef, faction: Faction): string[] {
    if (sc.mode === 'aircraft') {
      return faction === Faction.Poland
        ? ['Take off and intercept the bomber formation.', 'Shoot down at least four bombers.', 'Do not let three bombers release over the junction.', 'Land back at a friendly airfield.']
        : ['Escort the bombers to the railway junction.'];
    }
    const out = sc.zones.map((z) => `${faction === sc.attacker ? 'Capture' : 'Hold'} ${z.name}`);
    if (faction !== sc.attacker) out.push(`Hold out for ${Math.round(sc.timeLimitS / 60)} minutes or exhaust the enemy's reserves.`);
    for (const p of sc.protect ?? []) if (p.side === faction) out.push(p.label);
    if (sc.mode === 'tank') out.push('Knock out four enemy tanks.');
    return out;
  }

  /** Campaign debrief: records completion, shows the outcome and offers the next mission. */
  private storyEnd(b: Battle, onAgain: () => void): void {
    const m = findMission(b.scenario.campaign!.mission)!;
    const r = b.mission.result!;
    const won = r.winner === m.faction;
    if (won) markCompleted(m.id);
    const next = MISSIONS[MISSIONS.indexOf(m) + 1];
    const el = this.mount(`
      <div class="center debrief">
        <div class="date muted">${esc(m.date)} · ${esc(m.place)}</div>
        <h1 class="${won ? 'victory' : 'defeat'}">${won ? 'MISSION ACCOMPLISHED' : 'MISSION FAILED'}</h1>
        <p class="outro">${esc(won ? m.outro.win : m.outro.lose)}</p>
        <table class="stats" style="max-width:420px;margin:20px auto">
          <tr><th>Your kills</th><td>${b.stats.kills}</td></tr><tr><th>Deaths</th><td>${b.stats.deaths}</td></tr>
          <tr><th>Mission time</th><td>${Math.floor(b.mission.elapsed / 60)} min ${Math.round(b.mission.elapsed % 60)} s</td></tr>
        </table>
        <div class="row" style="justify-content:center">
          ${won && next ? '<button class="btn" id="next">Next mission</button>' : ''}
          ${won && !next ? '<button class="btn" id="fin">Campaign complete</button>' : ''}
          <button class="btn ${won ? 'secondary' : ''}" id="a">${won ? 'Play again' : 'Retry'}</button>
          <button class="btn secondary" id="m">Story menu</button>
        </div>
      </div>`, 'screen');
    el.querySelector('#a')!.addEventListener('click', onAgain);
    el.querySelector('#next')?.addEventListener('click', () => {
      this.act.quitToMenu();
      this.storyBriefing(next);
    });
    el.querySelector('#fin')?.addEventListener('click', () => {
      this.act.quitToMenu();
      this.mainMenu('story');
    });
    el.querySelector('#m')!.addEventListener('click', () => {
      this.act.quitToMenu();
      this.mainMenu('story');
    });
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
    let spawnId = b.lastDeploy?.spawnId;
    const KIND: Record<string, string> = { base: 'Main base', fob: 'Forward post', position: 'Position', village: 'Village', airfield: 'Airfield', staging: 'Staging area' };
    /** Why the current class or vehicle cannot spawn at a point ('' = it can). */
    const blocked = (sp: SpawnState): string => {
      const st = b.spawnStatus(sp, faction);
      if (!st.ok) return st.reason;
      if (sc.mode === 'infantry' && sp.def.classes && !sp.def.classes.includes(cls)) return `No ${CLASS_NAMES[cls].toLowerCase()} kit here`;
      if (sc.mode !== 'infantry' && vehicle && sp.def.vehicles && !sp.def.vehicles.includes(vehicle)) return 'Vehicle not available here';
      if (sc.mode !== 'infantry' && !sp.def.vehicles && sc.mode === 'aircraft') return 'No aircraft here';
      return '';
    };
    const spawnList = (): string => b.spawnsFor(faction).map((sp) => {
      const why = blocked(sp);
      return `<button class="card spawn ${sp.def.id === spawnId ? 'selected' : ''} ${why ? 'disabled' : ''}" data-sp="${sp.def.id}" ${why ? 'aria-disabled="true"' : ''}>
        <div class="k">${esc(sp.def.name)}</div><div class="s">${KIND[sp.def.kind]}${sp.def.crate ? ' · supply crate' : ''}${why ? ` · <span class="warn">${esc(why)}</span>` : ''}</div></button>`;
    }).join('');
    const tm = new TacticalMap(b);
    const fixSpawn = (): void => {
      const list = b.spawnsFor(faction);
      const cur = list.find((x) => x.def.id === spawnId);
      if (!cur || blocked(cur)) spawnId = list.find((x) => !blocked(x))?.def.id;
    };
    const render = (): void => {
      fixSpawn();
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
          <div class="loadout"><div><div class="cards" style="margin-top:0">${cards}</div>
            ${b.spawns.length ? `<h3 class="spawn-h">Spawn point</h3><div class="spawn-row"><div class="cards spawns" id="spawns">${spawnList()}</div><canvas class="deploy-map" id="dmap"></canvas></div>` : ''}</div><div class="detail">${detail}
            <div class="row"><button class="btn" id="dep">Deploy</button>${firstDeploy ? '' : '<button class="btn secondary" id="menu">Quit</button>'}</div></div></div>
        </div>`, 'screen solid');
      el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((x) => x.addEventListener('click', () => { cls = Number(x.dataset.c) as InfantryClass; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.addEventListener('click', () => { vehicle = x.dataset.v; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => x.addEventListener('click', () => { airStart = x.dataset.a === '1'; render(); }));
      const bindSpawns = (): void => {
        el.querySelectorAll<HTMLButtonElement>('[data-sp]').forEach((x) => x.addEventListener('click', () => {
          if (x.classList.contains('disabled')) return;
          spawnId = x.dataset.sp;
          render();
        }));
      };
      bindSpawns();
      const dmap = el.querySelector<HTMLCanvasElement>('#dmap');
      if (dmap) {
        tm.attach(dmap, {
          faction, compact: true, selectedSpawn: () => spawnId,
          pickSpawn: (id) => {
            const sp = b.spawns.find((x) => x.def.id === id);
            if (sp && !blocked(sp)) {
              spawnId = id;
              render();
            }
          },
        });
      }
      const dep = el.querySelector<HTMLButtonElement>('#dep')!;
      let last = -1;
      const tick = (): void => {
        if (!el.isConnected) return;
        const left = respawnAt - b.time;
        const rs = el.querySelector('#rs');
        if (rs) rs.textContent = left > 0 ? `Ready in ${Math.ceil(left)} s` : '';
        const none = b.spawns.length > 0 && !spawnId;
        dep.disabled = left > 0 || none;
        dep.style.opacity = dep.disabled ? '0.5' : '1';
        // Spawn availability changes as the battle moves (positions lost, enemies close).
        if (b.time - last > 1) {
          last = b.time;
          fixSpawn();
          const box = el.querySelector('#spawns');
          if (box) {
            box.innerHTML = spawnList();
            bindSpawns();
          }
        }
        window.setTimeout(tick, 200);
      };
      tick();
      dep.addEventListener('click', () => {
        if (respawnAt - b.time > 0) return;
        fixSpawn();
        if (b.spawns.length && !spawnId) return;
        audio.init();
        this.act.deploy({ faction, cls, vehicle, airStart, spawnId });
      });
      el.querySelector('#menu')?.addEventListener('click', () => this.act.quitToMenu());
    };
    render();
  }

  /**
   * Supply crate: choose the equipment your class may carry (historical weapons of your side). The
   * game keeps running behind the screen, so open it under cover.
   */
  crate(s: Soldier, crateName: string, onApply: (c: EquipChoice) => void, onClose: () => void): void {
    const opts = crateOptions(s.faction, s.cls);
    const cur = s.currentEquipment();
    const c: EquipChoice = { ...cur };
    if (!opts.primary.includes(c.primary)) c.primary = opts.primary[0];
    if (c.secondary && !opts.secondary.includes(c.secondary)) c.secondary = opts.secondary[0] ?? null;
    if (!opts.grenades.includes(c.grenade)) c.grenade = opts.grenades[0];
    const ammoFor = (wid: string): string[] => {
      const base = findWeapon(wid).munition;
      const d = findMunition(base).diameterMm;
      // Same calibre and same cartridge family (anti-tank rifle rounds do not fit a rifle).
      const at = new Set(WEAPONS.filter((w) => w.category === 'atRifle').map((w) => w.munition));
      return [base, ...opts.ammo.filter((m) => m !== base && findMunition(m).diameterMm === d && at.has(m) === at.has(base))];
    };
    if (!ammoFor(c.primary).includes(c.ammo)) c.ammo = findWeapon(c.primary).munition;
    // Full issue on taking from the crate.
    c.bandages = opts.bandages;
    c.medKits = opts.medKits;
    c.repairKits = opts.repairKits;
    c.grenades = Math.max(c.grenades, Math.min(2, opts.maxGrenades));
    const weight = (): number => {
      let kg = findWeapon(c.primary).weightKg + (c.secondary ? findWeapon(c.secondary).weightKg : 0);
      kg += c.grenades * findGrenade(c.grenade).massKg + c.bandages * 0.08 + c.medKits * 0.25 + c.repairKits * 0.9 + (c.binoculars ? 0.9 : 0);
      return kg + 9; // uniform, helmet, belt, pack, entrenching tool
    };
    const render = (): void => {
      const wcard = (id: string, sel: boolean, attr: string): string => {
        const w = findWeapon(id);
        return `<button class="card ${sel ? 'selected' : ''}" ${attr}="${id}"><div class="k">${esc(w.name)}</div>
          <div class="s">${w.mode === 'bolt' ? 'Bolt action' : w.mode === 'auto' ? 'Automatic' : w.mode === 'semi' ? 'Semi-automatic' : 'Single shot'} · ${w.magazine} rds · ${w.muzzleVelocity} m/s · ${w.weightKg} kg</div></button>`;
      };
      const stepper = (id: string, label: string, val: number, max: number): string => max <= 0 ? '' : `
        <div class="stepper"><span>${label}</span><button class="btn secondary" data-dec="${id}" ${val <= 0 ? 'disabled' : ''}>−</button><b>${val}</b><button class="btn secondary" data-inc="${id}" ${val >= max ? 'disabled' : ''}>+</button><span class="muted">max ${max}</span></div>`;
      const el = this.mount(`
        <div class="crate">
          <div class="crate-head"><div><h2>WEAPON CRATE</h2><div class="muted">${esc(crateName)} · ${esc(CLASS_NAMES[s.cls])} · ${factionName(s.faction)}</div></div>
            <div class="muted">Carried weight <b id="kg">${weight().toFixed(1)} kg</b></div></div>
          <h3>Primary weapon</h3><div class="cards">${opts.primary.map((id) => wcard(id, id === c.primary, 'data-p')).join('')}</div>
          ${ammoFor(c.primary).length > 1 ? `<h3>Ammunition</h3><div class="cards">${ammoFor(c.primary).map((m) => `<button class="card ${m === c.ammo ? 'selected' : ''}" data-am="${m}"><div class="k">${esc(findMunition(m).name)}</div><div class="s">${Math.round(findMunition(m).penetrationMm)} mm penetration at the muzzle</div></button>`).join('')}</div>` : ''}
          ${opts.secondary.length ? `<h3>Sidearm</h3><div class="cards"><button class="card ${!c.secondary ? 'selected' : ''}" data-sec=""><div class="k">None</div><div class="s">Lighter load</div></button>${opts.secondary.map((id) => wcard(id, id === c.secondary, 'data-sec')).join('')}</div>` : ''}
          ${opts.maxGrenades > 0 ? `<h3>Grenades</h3><div class="cards">${opts.grenades.map((g) => `<button class="card ${g === c.grenade ? 'selected' : ''}" data-g="${g}"><div class="k">${esc(findGrenade(g).name)}</div><div class="s">${esc(findGrenade(g).note)} Fuse ${findGrenade(g).fuse} s.</div></button>`).join('')}</div>` : ''}
          <h3>Equipment</h3>
          <div class="steppers">
            ${stepper('grenades', 'Grenades', c.grenades, opts.maxGrenades)}
            ${stepper('bandages', 'Field dressings', c.bandages, opts.bandages)}
            ${stepper('medKits', 'Medical kits', c.medKits, opts.medKits)}
            ${stepper('repairKits', 'Repair kits', c.repairKits, opts.repairKits)}
            ${opts.binoculars ? `<label class="stepper"><span>Binoculars</span><input type="checkbox" id="bino" ${c.binoculars ? 'checked' : ''}></label>` : ''}
          </div>
          <div class="row"><button class="btn" id="take">Take equipment</button><button class="btn secondary" id="refill">Refill ammunition only</button><button class="btn secondary" id="close">Close (Esc)</button></div>
          <p class="muted" style="font-size:12px">The battle continues while the crate is open. Taking equipment issues full magazines.</p>
        </div>`, 'screen crate-screen');
      const on = (sel: string, fn: (el: HTMLElement) => void): void => el.querySelectorAll<HTMLElement>(sel).forEach((x) => x.addEventListener('click', () => { fn(x); render(); }));
      on('[data-p]', (x) => {
        c.primary = x.dataset.p!;
        c.ammo = findWeapon(c.primary).munition;
      });
      on('[data-am]', (x) => (c.ammo = x.dataset.am!));
      on('[data-sec]', (x) => (c.secondary = x.dataset.sec || null));
      on('[data-g]', (x) => (c.grenade = x.dataset.g!));
      const max: Record<string, number> = { grenades: opts.maxGrenades, bandages: opts.bandages, medKits: opts.medKits, repairKits: opts.repairKits };
      on('[data-inc]', (x) => {
        const k = x.dataset.inc as 'grenades';
        c[k] = Math.min(max[k], c[k] + 1);
      });
      on('[data-dec]', (x) => {
        const k = x.dataset.dec as 'grenades';
        c[k] = Math.max(0, c[k] - 1);
      });
      el.querySelector<HTMLInputElement>('#bino')?.addEventListener('change', (e) => {
        c.binoculars = (e.target as HTMLInputElement).checked;
        render();
      });
      el.querySelector('#take')!.addEventListener('click', () => onApply({ ...c }));
      el.querySelector('#refill')!.addEventListener('click', () => onApply({ ...cur, bandages: Math.max(cur.bandages, opts.bandages), grenades: Math.max(cur.grenades, Math.min(2, opts.maxGrenades)) }));
      el.querySelector('#close')!.addEventListener('click', onClose);
    };
    render();
  }

  /** Full-screen tactical map (M). The battle continues underneath. */
  mapScreen(b: Battle, faction: Faction, tm: TacticalMap, onClose: () => void): void {
    const zone = b.mission.activeCapture?.zone?.def;
    const left = Math.max(0, b.scenario.timeLimitS - b.mission.elapsed);
    const el = this.mount(`
      <div class="map-head">
        <div><b>${esc(b.scenario.title.toUpperCase())}</b> <span class="muted">· ${esc(b.world.terrain.name)} · ${esc(b.scenario.date)}</span></div>
        <div class="muted">${zone ? `Objective: <b>${esc(zone.name)}</b> · ` : ''}${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} left · ${factionName(faction)} tickets ${b.mission.tickets[faction]}</div>
        <div class="row" style="margin:0"><button class="btn secondary" id="me">Centre on me</button><button class="btn secondary" id="all">Whole map</button><button class="btn" id="close">Close (${esc(keyName('map'))})</button></div>
      </div>
      <canvas class="map-canvas" id="tmap"></canvas>
      <div class="map-hint muted">Wheel: zoom · drag: pan · ${esc(keyName('map'))} or Esc: close</div>`, 'screen map-screen');
    const c = el.querySelector<HTMLCanvasElement>('#tmap')!;
    tm.attach(c, { faction });
    el.querySelector('#close')!.addEventListener('click', onClose);
    el.querySelector('#all')!.addEventListener('click', () => tm.fit());
    el.querySelector('#me')!.addEventListener('click', () => {
      const p = b.playerPosition();
      if (p) tm.focus(p.x, p.z, b.scenario.mode === 'aircraft' ? 15 : 0.8);
    });
  }

  pause(): void {
    const k = (a: Action): string => `<kbd>${esc(keyName(a))}</kbd>`;
    const el = this.mount(`
      <div class="center">
        <h1>PAUSED</h1>
        <div class="row" style="justify-content:center">
          <button class="btn" id="r">Resume</button><button class="btn secondary" id="d">Redeploy</button><button class="btn secondary" id="s">Settings</button><button class="btn secondary" id="q">Quit to menu</button>
        </div>
        <div class="keys">
          <div><h4>Infantry</h4>${k('forward')}${k('left')}${k('back')}${k('right')} move · ${k('sprint')} sprint<br><kbd>LMB</kbd> fire / use item · <kbd>RMB</kbd> aim<br>${k('reload')} reload · ${k('crouch')} crouch · ${k('jump')} jump<br>${k('slot1')}–${k('slot6')} inventory · ${k('grenade')} grenade<br>${k('interact')} interact · ${k('heal')} treat / repair · ${k('bandage')} bandage<br>${k('map')} map · ${k('thirdPerson')} third person</div>
          <div><h4>Tank</h4>${k('forward')}/${k('back')} throttle · ${k('left')}/${k('right')} steer<br>Mouse aims the turret<br><kbd>LMB</kbd> main gun · ${k('mg')} MG<br><kbd>RMB</kbd> gunner sight<br>${k('slot1')}/${k('slot2')} AP / HE · ${k('camera')} camera<br>${k('interact')} dismount · ${k('map')} map</div>
          <div><h4>Aircraft</h4>${k('back')}/${k('forward')} pitch up/down · ${k('left')}/${k('right')} roll<br>${k('yawLeft')}/${k('yawRight')} rudder · mouse = stick<br>${k('throttleUp')}/${k('throttleDown')} throttle · ${k('engine')} engine<br><kbd>LMB</kbd>/${k('mg')} guns · ${k('bomb')} bomb<br>${k('gear')} gear · ${k('flaps')} flaps · ${k('brakes')} brakes<br>${k('camera')} camera · <kbd>RMB</kbd> look around</div>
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
    if (b.scenario.campaign) {
      this.storyEnd(b, onAgain);
      return;
    }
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
