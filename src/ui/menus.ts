// DOM menus: main menu (with all sections), briefing, deploy (faction/class/vehicle), pause and end screens.
import { audio } from '../core/audio';
import {
  Action, ACTION_GROUPS, ACTION_LABELS, applyRealismPreset, bindingConflicts, codeName, customization, DEFAULT_BINDINGS, FIXED_KEYS, key, profile, REALISM_PRESETS,
  saveCustomization, saveProfile, saveSettings, settings,
} from '../core/settings';
import { PreviewStage } from './preview';
import { acceptFriend, account, addFriend, checkGrants, configured, listFriends, login, logout, onAccountChange, register, removeFriend, resetPassword, syncNow } from '../online/account';
import { FACES, HEADGEAR, UNIFORMS } from '../sim/uniforms';
import { AIRCRAFT_SCHEMES, TANK_SCHEMES } from '../world/liveries';
import { Faction, factionName, findMunition, opponent } from '../sim/ballistics';
import { findTank, TANKS, tankNation, tanks1939 } from '../sim/armor';
import { deployTanks, isDeployTank } from '../game/tankDeploy';
import { AIRCRAFT, aeroFor, findAircraft, isBomber } from '../sim/flight';
import { CLASS_NAMES, crateOptions, findGrenade, findLoadout, findWeapon, INFANTRY_CLASSES, InfantryClass, WEAPONS } from '../sim/infantry';
import type { Soldier } from '../entities/soldier';
import type { SupplyCrate } from '../entities/crate';
import {
  cannotTake, CARRY, carriedKg, countryOf, fillAmmo, fireModeName, itemInfo, type ItemKind, maxReserve, putBack, type Returnable, takeMany, takeOne,
} from '../sim/items';
import { hasWeaponModel } from '../world/models';
import { itemIcon } from './itemIcons';
import { WeaponViewer } from './weaponViewer';
import { TacticalMap } from './tacticalMap';
import { MAX_PLAYERS, Room } from '../online/room';
import { findWheeled, spawnVehicles } from '../sim/vehicles';
import { BATTLES, type BattleDef, battlesByYear } from '../game/battles';
import { COUNTRY_TABS, infantryBattles, loadCountryTab, plannedBattles, saveCountryTab, tabScenarios } from '../game/countryTabs';
import { COUNTRIES, type CountryId } from '../sim/countries';
import { nationOf, scenarioNations, sideArmy, sideName } from '../sim/nations';
import { flagSvg } from './flags';
import { battleModeScenarios, CAMPAIGN_TITLE, CHARACTERS, CampaignMission, completed, findMission, isUnlocked, markCompleted, MISSIONS } from '../game/campaign';
import { keyName } from '../core/settings';
import { TERRAINS } from '../sim/terrain';
import { Battle, DeployChoice, SpawnState } from '../game/battle';
import { ScenarioDef, SCENARIOS } from '../game/scenarios';
import { buildStamp } from './buildInfo';
import { coinTally, formatCoins, tallySummary } from '../game/coins';
import { loadSeen, markSeen, NEWS, type NewsItem, newsDate } from './news';

/** Most update cards shown at once in the pop-up; the rest wait in the What's new page. */
const POSTER_MAX = 6;
/** Updates not seen yet, newest first. A first visit (nothing seen) shows only the newest day's updates. */
export function unseenNews(news: readonly NewsItem[] = NEWS, seen: ReadonlySet<string> = loadSeen()): NewsItem[] {
  const list = news.filter((n) => !seen.has(n.id)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (!seen.size && list.length) return list.filter((n) => n.date === list[0].date);
  return list;
}

let battleList: ScenarioDef[] | null = null;
/** Built-in battles plus the story maps in Battle Mode. */
export const allScenarios = (): ScenarioDef[] => (battleList ??= [...SCENARIOS, ...battleModeScenarios()]);
/** Engine test battles (ScenarioDef.test) are listed only in a development build. */
const SHOW_TESTS = import.meta.env.DEV;
const infantryList = (list: ScenarioDef[]): ScenarioDef[] => infantryBattles(list, SHOW_TESTS);

export interface UiActions {
  startMission(sc: ScenarioDef, faction: Faction): void;
  startOnline(sc: ScenarioDef, faction: Faction, room: Room): void;
  deploy(choice: DeployChoice): void;
  resume(): void;
  redeploy(): void;
  quitToMenu(): void;
  settingsChanged(): void;
}

type Section = 'customization' | 'story' | 'play' | 'aircraft' | 'infantry' | 'tanks' | 'multiplayer' | 'missions' | 'vehicles' | 'settings' | 'profile' | 'shop' | 'news';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Ui {
  private readonly root: HTMLElement;
  private readonly act: UiActions;
  private screen: HTMLElement | null = null;
  /** 3D barracks / hangar / garage rendered behind the menus. */
  readonly stage = new PreviewStage();
  /** 3D weapon view for the crate screen (its own small WebGL canvas). */
  readonly viewer = new WeaponViewer();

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

  // ------------------------------------------------------------------------------------------
  /**
   * Main menu. Without a section: the landing page, with the player's soldier (or aircraft or tank)
   * standing in the 3D barracks (hangar, garage) to the right, and the player name at the top.
   */
  mainMenu(section?: Section): void {
    if (section === 'customization') {
      this.customization();
      return;
    }
    const items: [Section, string][] = [
      ['story', 'STORY MODE'], ['multiplayer', 'MULTIPLAYER'], ['infantry', 'INFANTRY'], ['aircraft', 'AIRCRAFT'], ['tanks', 'TANKS'],
      ['customization', 'CUSTOMIZATION'], ['profile', 'PLAYER PROFILE'], ['settings', 'SETTINGS'],
    ];
    const landing = !section;
    const won = profile.missionsWon, kills = profile.kills;
    const el = this.mount(`
      <div class="menu-wrap ${landing ? 'landing' : ''}">
        <div class="menu-side">
          <div class="brand"><h1>WARBOUND</h1><div class="brand-tag">World War II</div><p>Infantry · Air · Armour</p></div>
          <nav class="main">${items.map(([k, l]) => `<button data-s="${k}" class="${k === section ? 'active' : ''}">${l}</button>`).join('')}</nav>
          <div class="menu-foot">${landing ? '' : `<button class="news-btn ${section === 'news' ? 'active' : ''}" data-s="news">What's new</button>`}
            <div class="build-stamp">${esc(buildStamp())}</div></div>
        </div>
        ${landing ? `<div class="stage-area" id="stage"><div class="userbox"><div class="callsign">${esc(profile.callsign)}</div><div class="muted">${this.accountLine()} · ${kills} kills · ${won} missions won</div></div>
          <aside class="side-right" aria-label="Coins, shop and news">
            <div class="coins-banner" title="Coins: earned in battle, spent in the shop when it opens">
              <span class="coin-icon" aria-hidden="true"></span>
              <div><div class="coins-amount">${formatCoins(profile.coins)}</div><div class="coins-label">COINS</div></div>
            </div>
            <button class="shop-banner" data-s="shop"><span class="shop-title">SHOP</span><span class="shop-sub">Uniforms and kit · coming soon</span></button>
            <button class="news-btn" data-s="news">What's new</button>
          </aside>
          <div class="stage-hint muted">Drag to rotate · wheel to zoom · change the look in Customization · <kbd>F10</kbd> fullscreen</div></div>` : '<section class="panel" id="panel"></section>'}
      </div>`, landing ? 'screen clear' : 'screen');
    el.querySelectorAll<HTMLButtonElement>('nav.main button, .news-btn, .shop-banner').forEach((b) => b.addEventListener('click', () => this.mainMenu(b.dataset.s as Section)));
    this.showcase(0); // the soldier stands in the middle, between the menu and the coins column
    if (landing) this.stage.attach(el.querySelector<HTMLElement>('#stage')!);
    else this.section(el.querySelector<HTMLElement>('#panel')!, section);
    if (landing) void checkGrants();
    if (landing && !this.showReward()) {
      const n = unseenNews();
      if (n.length) this.poster(n);
    }
  }

  /** The coins banner and a pending reward follow the cloud profile when it arrives after sign-in. */
  private watchAccount(): void {
    if (this.accountWatched) return;
    this.accountWatched = true;
    onAccountChange(() => {
      const amount = this.root.querySelector<HTMLElement>('.menu-wrap.landing .coins-amount');
      if (!amount) return; // only on the main menu, never during a battle
      amount.textContent = formatCoins(profile.coins);
      this.showReward();
    });
  }
  private accountWatched = false;

  /** Shows the first reward waiting in the profile (e.g. "Number 1 player"); true when one is shown. */
  private showReward(): boolean {
    this.watchAccount();
    const r = profile.rewards?.[0];
    if (!r) return false;
    if (this.posterEl) {
      if (this.posterEl.dataset.reward === r.id) return true;
      this.posterEl.remove(); // a reward goes before a What's new poster
      this.posterEl = null;
    }
    const el = document.createElement('div');
    el.className = 'poster-back';
    el.dataset.reward = r.id;
    el.innerHTML = `<div class="poster reward" role="dialog" aria-label="Reward">
        <div class="poster-kicker">Reward</div>
        <div class="reward-coins"><span class="coin-icon" aria-hidden="true"></span><span>+${formatCoins(r.coins)} coins</span></div>
        <h2>${esc(r.title)}</h2><p>${esc(r.text)}</p>
        <div class="row"><button class="btn" data-a="collect">Collect</button></div>
      </div>`;
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-a="collect"]')) {
        audio.click();
        profile.rewards = (profile.rewards ?? []).filter((x) => x.id !== r.id);
        profile.collectedRewards = [...(profile.collectedRewards ?? []), r.id].slice(-50);
        saveProfile();
        el.remove();
        this.posterEl = null;
        if (!this.showReward()) {
          const n = unseenNews();
          if (n.length) this.poster(n);
        }
      }
    });
    this.root.appendChild(el);
    this.posterEl = el;
    return true;
  }

  // ------------------------------------------------------------------------------------------
  // "What's new": posters, the pop-up and the list

  private posterEl: HTMLElement | null = null;

  private posterArt(n: NewsItem): string {
    return n.art ? `<div class="poster-art tone-${n.art.tone}"><span>${esc(n.art.word)}</span></div>` : '';
  }

  /** `from`: the menu section the news card was opened from (none: the landing page). */
  private newsAction(n: NewsItem, from?: Section): void {
    const a = n.action;
    if (!a) return;
    if ('play' in a) {
      const sc = allScenarios().find((x) => x.id === a.play);
      if (sc) this.briefing(sc, from);
    } else this.mainMenu(a.open);
  }

  /**
   * Pop-up for the updates the player has not seen: one card, or every new card side by side when a big
   * update brings several. One OK button dismisses them all; each card keeps its own Play/Open button.
   */
  private poster(list: NewsItem[]): void {
    if (this.posterEl || !list.length) return;
    const el = document.createElement('div');
    el.className = 'poster-back';
    const shown = list.slice(0, POSTER_MAX);
    const more = list.length - shown.length;
    const card = (n: NewsItem, i: number): string => `<article class="poster-card">
        <div class="poster-kicker">What's new · ${esc(newsDate(n.date))}</div>${this.posterArt(n)}
        <h2>${esc(n.title)}</h2><p>${esc(n.text)}</p>
        ${n.action ? `<div class="row"><button class="btn secondary" data-go="${i}">${'play' in n.action ? 'Play' : 'Open'}</button></div>` : ''}
      </article>`;
    el.innerHTML = `<div class="poster${shown.length > 1 ? ' multi' : ''}" role="dialog" aria-label="What's new">
        ${shown.length > 1 ? `<div class="poster-head">${shown.length} new updates</div>` : ''}
        <div class="poster-cards">${shown.map(card).join('')}</div>
        ${more > 0 ? `<p class="muted small poster-more">+${more} more in What's new</p>` : ''}
        <div class="row poster-ok"><button class="btn" data-a="ok">OK</button></div>
      </div>`;
    const close = (): void => {
      markSeen(NEWS.map((x) => x.id));
      el.remove();
      this.posterEl = null;
    };
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const go = t.closest<HTMLElement>('[data-go]')?.dataset.go;
      const a = t.closest<HTMLElement>('[data-a]')?.dataset.a;
      if (go !== undefined) {
        close();
        this.newsAction(shown[Number(go)]);
      } else if (e.target === el || a === 'ok') close();
      if (go !== undefined || a) audio.click();
    });
    this.root.appendChild(el);
    this.posterEl = el;
  }

  private newsPanel(panel: HTMLElement): void {
    panel.innerHTML = `<h2>What's new</h2><p class="muted">Recent updates to the front.</p>
      <div class="news-list">${NEWS.map((n, i) => `<article class="news-item">${this.posterArt(n)}<div>
        <div class="muted small">${esc(newsDate(n.date))}</div><h3>${esc(n.title)}</h3><p>${esc(n.text)}</p>
        ${n.action ? `<button class="btn secondary" data-n="${i}">${'play' in n.action ? 'Play' : 'Open'}</button>` : ''}</div></article>`).join('')}</div>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => b.addEventListener('click', () => {
      audio.click();
      this.newsAction(NEWS[Number(b.dataset.n)], 'news');
    }));
  }

  private shopPanel(panel: HTMLElement): void {
    const nations = [['Poland', 'Wojsko Polskie: rogatywka caps, wz. 31 helmets, greatcoats, kit'], ['Germany', 'Wehrmacht: field caps, M35 helmets, tunics, kit']];
    panel.innerHTML = `<h2>Shop</h2>
      <p class="shop-soon">Uniforms and kit for your own soldier. <b>Coming soon.</b></p>
      <p class="coins-note">You have <b>${formatCoins(profile.coins)} coins</b> to spend when the shop opens. Earn them in battle: kills, tanks, aircraft and victories.</p>
      <div class="cards">${nations.map(([n, d]) => `<div class="card disabled" aria-disabled="true"><div class="k">${n}</div><div class="s">${d}</div><div class="d"><span class="tag">Coming soon</span></div></div>`).join('')}</div>
      <p class="muted small" style="margin-top:14px">More nations later.</p>
      <div class="row"><button class="btn secondary" id="shop-back">Back</button></div>`;
    panel.querySelector('#shop-back')!.addEventListener('click', () => {
      audio.click();
      this.mainMenu();
    });
  }

  /** One line about the online account (filled in by the accounts module). */
  accountLine: () => string = () => 'Local profile';

  /** Puts the chosen showcase subject on the 3D stage. */
  private showcase(shift: number): void {
    const c = customization;
    this.stage.detach();
    this.stage.shift = shift;
    if (c.showcase === 'aircraft') this.stage.showAircraft(c.aircraft, findAircraft(c.aircraft).side);
    else if (c.showcase === 'tank') this.stage.showTank(c.tank, TANKS.find((t) => t.id === c.tank)?.side ?? Faction.Poland);
    else this.stage.showSoldier(c.faction as Faction, c.infantryClass as InfantryClass);
  }

  // ------------------------------------------------------------------------------------------
  // Customization: barracks, hangar and garage
  // ------------------------------------------------------------------------------------------
  customization(tab: 'soldier' | 'aircraft' | 'tank' | 'specs' = 'soldier'): void {
    const c = customization;
    const faction = c.faction as Faction;
    const opt = (key: string, label: string, sel: boolean, note = ''): string =>
      `<button class="opt ${sel ? 'selected' : ''}" data-k="${key}" title="${esc(note)}"><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</button>`;
    let body = '';
    if (tab === 'soldier') {
      const cls = c.infantryClass as InfantryClass;
      const look = c.soldier[faction];
      const weapons = crateOptions(faction, cls).primary;
      const curW = c.weapons?.[`${faction}:${cls}`] ?? findLoadout(faction, cls).primary;
      body = `
        <h3>Class</h3><div class="opts">${INFANTRY_CLASSES.map((k) => opt(`cls:${k}`, CLASS_NAMES[k], k === cls)).join('')}</div>
        <h3>Weapon</h3><div class="opts">${weapons.map((w) => opt(`wpn:${w}`, findWeapon(w).name, w === curW, `${findWeapon(w).muzzleVelocity} m/s · ${findWeapon(w).weightKg} kg`)).join('')}</div>
        <h3>Uniform</h3><div class="opts">${UNIFORMS[faction].map((u, i) => opt(`uni:${i}`, u.name, i === look.uniform, u.note)).join('')}</div>
        <h3>Headgear</h3><div class="opts">${HEADGEAR[faction].map((h, i) => opt(`hg:${i}`, h.name, i === look.headgear, h.note)).join('')}</div>
        <h3>Face</h3><div class="opts">${FACES.map((f, i) => opt(`face:${i}`, f.name, i === look.face)).join('')}</div>
        <h3>Equipment</h3><div class="opts">${(['pack', 'breadBag', 'gasMask', 'medBag'] as const).map((k) => opt(`eq:${k}`, { pack: 'Backpack', breadBag: 'Bread bag', gasMask: 'Gas mask', medBag: 'Medical bag' }[k], look.equipment[k])).join('')}</div>`;
    } else if (tab === 'aircraft') {
      const list = AIRCRAFT.filter((a) => Battle.aircraftChoices(faction).includes(a.id));
      if (!list.some((a) => a.id === c.aircraft)) c.aircraft = list[0].id;
      const a = findAircraft(c.aircraft);
      const paint = c.aircraftPaint[a.id] ?? 0;
      const lo = c.aircraftLoadout?.[a.id] ?? { fuel: 1, bombs: true };
      const bombKg = a.bombs.reduce((s2, b) => s2 + findMunition(b.munition).massKg * b.count, 0);
      const mass = a.emptyMass + aeroFor(a).payloadFixedKg + a.fuelKg * lo.fuel + (lo.bombs ? bombKg : 0);
      body = `
        <h3>Aircraft</h3><div class="opts">${list.map((x) => opt(`air:${x.id}`, x.name, x.id === a.id, `${x.maxSpeedKmh} km/h`)).join('')}</div>
        <h3>Paint scheme</h3><div class="opts">${AIRCRAFT_SCHEMES[faction].map((p, i) => opt(`paint:${i}`, p.name, i === paint, p.note)).join('')}</div>
        <h3>Loadout</h3>
        <div class="form"><label for="fuel">Fuel ${Math.round(lo.fuel * 100)} %</label><input id="fuel" type="range" min="0.3" max="1" step="0.05" value="${lo.fuel}"></div>
        ${a.bombs.length ? `<div class="opts">${opt('bombs:1', `Bombs (${Math.round(bombKg)} kg)`, lo.bombs)}${opt('bombs:0', 'No bombs', !lo.bombs)}</div>` : ''}
        <p class="muted small">Take-off mass ${Math.round(mass)} kg · wing loading ${Math.round(mass / a.wingArea)} kg/m². Less fuel and no bombs climb and turn better; the flight model uses this mass.</p>`;
    } else if (tab === 'tank') {
      const list = tanks1939(faction);
      if (!list.some((t) => t.id === c.tank)) c.tank = list[0].id;
      const t = TANKS.find((x) => x.id === c.tank)!;
      const camo = c.tankCamo[t.id] ?? 0;
      const mix = c.tankAmmo?.[t.id] ?? 0;
      body = `
        <h3>Vehicle</h3><div class="opts">${list.map((x) => opt(`tank:${x.id}`, x.name, x.id === t.id, `${x.massT} t · ${x.armor.hullFront} mm`)).join('')}</div>
        <h3>Camouflage</h3><div class="opts">${TANK_SCHEMES[faction].map((p, i) => opt(`camo:${i}`, p.name, i === camo, p.note)).join('')}</div>
        ${t.ammo.length >= 2 ? `<h3>Ammunition</h3><div class="opts">${['Standard', 'More armour-piercing', 'More high-explosive'].map((n, i) => opt(`mix:${i}`, n, i === mix)).join('')}</div>
        <p class="muted small">${t.ammo.map((x) => `${esc(findMunition(x.munition).name)} × ${x.count}`).join(' · ')} (standard). The mix moves 30 % between the two.</p>` : '<p class="muted small">Machine-gun armed: no ammunition choice.</p>'}`;
    } else {
      body = '<div id="specs"></div>';
    }
    const el = this.mount(`
      <div class="custom">
        <div class="custom-panel">
          <div class="row" style="margin:0 0 10px;justify-content:space-between"><h2 style="margin:0">Customization</h2><button class="btn secondary" id="back">Back</button></div>
          <div class="tabs">${(['soldier', 'aircraft', 'tank', 'specs'] as const).map((t) => `<button class="tab ${t === tab ? 'active' : ''}" data-tab="${t}">${{ soldier: 'Barracks', aircraft: 'Hangar', tank: 'Garage', specs: 'Specifications' }[t]}</button>`).join('')}</div>
          ${tab !== 'specs' ? `<div class="faction-pick" style="margin:8px 0">${[Faction.Poland, Faction.Germany].map((f) => `<button class="card ${f === faction ? 'selected' : ''}" data-f="${f}"><div class="k">${f === Faction.Poland ? 'WOJSKO POLSKIE' : 'WEHRMACHT'}</div></button>`).join('')}</div>` : ''}
          ${body}
          ${tab !== 'specs' ? `<div class="row"><button class="btn secondary" id="showcase">${c.showcase === (tab === 'tank' ? 'tank' : tab) ? 'Shown on the main menu' : 'Show on the main menu'}</button></div>` : ''}
          <p class="muted small">Your choices are saved and used in battle: the soldier you deploy, the aircraft you fly and the tank you command look and carry exactly this.</p>
        </div>
        <div class="stage-area" id="stage"><div class="stage-hint muted">Drag to rotate · wheel to zoom</div></div>
      </div>`, tab === 'specs' ? 'screen' : 'screen clear');
    const save = (): void => {
      saveCustomization();
      this.customization(tab);
    };
    el.querySelector('#back')!.addEventListener('click', () => this.mainMenu());
    el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.customization(b.dataset.tab as typeof tab)));
    el.querySelectorAll<HTMLButtonElement>('[data-f]').forEach((b) => b.addEventListener('click', () => {
      c.faction = Number(b.dataset.f);
      save();
    }));
    el.querySelector('#showcase')?.addEventListener('click', () => {
      c.showcase = tab === 'tank' ? 'tank' : tab === 'aircraft' ? 'aircraft' : 'soldier';
      save();
    });
    el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) => b.addEventListener('click', () => {
      const [k, v] = b.dataset.k!.split(':');
      const look = c.soldier[faction];
      c.weapons ??= {};
      c.aircraftLoadout ??= {};
      c.tankAmmo ??= {};
      if (k === 'cls') c.infantryClass = Number(v);
      else if (k === 'wpn') c.weapons[`${faction}:${c.infantryClass}`] = v;
      else if (k === 'uni') look.uniform = Number(v);
      else if (k === 'hg') look.headgear = Number(v);
      else if (k === 'face') look.face = Number(v);
      else if (k === 'eq') look.equipment[v as 'pack'] = !look.equipment[v as 'pack'];
      else if (k === 'air') c.aircraft = v;
      else if (k === 'paint') c.aircraftPaint[c.aircraft] = Number(v);
      else if (k === 'bombs') c.aircraftLoadout[c.aircraft] = { ...(c.aircraftLoadout[c.aircraft] ?? { fuel: 1, bombs: true }), bombs: v === '1' };
      else if (k === 'tank') c.tank = v;
      else if (k === 'camo') c.tankCamo[c.tank] = Number(v);
      else if (k === 'mix') c.tankAmmo[c.tank] = Number(v);
      save();
    }));
    el.querySelector<HTMLInputElement>('#fuel')?.addEventListener('change', (e) => {
      c.aircraftLoadout ??= {};
      c.aircraftLoadout[c.aircraft] = { ...(c.aircraftLoadout[c.aircraft] ?? { fuel: 1, bombs: true }), fuel: Number((e.target as HTMLInputElement).value) };
      save();
    });
    if (tab === 'specs') {
      this.vehicles(el.querySelector<HTMLElement>('#specs')!);
      return;
    }
    // Stage: what is being customised, offset to the right of the panel.
    this.stage.detach();
    this.stage.shift = 0.22;
    if (tab === 'aircraft') this.stage.showAircraft(c.aircraft, faction);
    else if (tab === 'tank') this.stage.showTank(c.tank, faction);
    else this.stage.showSoldier(faction, c.infantryClass as InfantryClass);
    this.stage.attach(el.querySelector<HTMLElement>('#stage')!);
  }

  private missionCards(list: ScenarioDef[]): string {
    const mode = { infantry: 'Infantry', tank: 'Tanks', aircraft: 'Aircraft' };
    return `<div class="cards">${list.map((s) => `
      <button class="card" data-m="${s.id}">
        <div class="k">${esc(s.title)}</div>
        <div class="s">${esc(s.subtitle)}</div>
        <div class="d">${s.test ? '<span class="tag">TEST</span>' : ''}<span class="tag">${mode[s.mode]}</span><span class="tag">${esc(s.date)}</span></div>
      </button>`).join('')}</div>`;
  }

  /** Country tab of the Infantry section (remembered per player). */
  private infantryTab: CountryId = loadCountryTab();

  /** Infantry battles grouped by country: a row of country tabs, then that country's battles or its planned ones. */
  private infantryPanel(panel: HTMLElement): void {
    const tab = COUNTRY_TABS.find((t) => t.id === this.infantryTab) ?? COUNTRY_TABS[0];
    const battles = tabScenarios(tab.id, infantryList(allScenarios()));
    const soon = plannedBattles(tab, battles);
    const label = (id: CountryId): string => (id === 'US' ? 'USA' : COUNTRIES[id].name);
    panel.innerHTML = `<h2>INFANTRY</h2>
      <p class="muted">First-person infantry combat with ballistic bullets, material penetration, wounds and bleeding, suppression and seven classes. Choose a country, then a battle; you can play either side in each one.</p>
      <div class="countries">${COUNTRY_TABS.map((t) => `<button class="cchip ${t.id === tab.id ? 'active' : ''}" data-ctab="${t.id}">${flagSvg(t.id, 24, 16)}${esc(label(t.id))}</button>`).join('')}</div>
      ${battles.length ? this.missionCards(battles) : ''}
      ${soon.length ? `<h3>Coming soon</h3><div class="cards">${soon.map((p) => `<div class="card disabled" aria-disabled="true"><div class="k">${esc(p.name)}</div><div class="s">${esc(p.def?.place ?? '')}</div><div class="d"><span class="tag">Coming soon</span>${p.def ? `<span class="tag">${esc(p.def.dates)}</span>` : ''}</div></div>`).join('')}</div>` : ''}`;
    panel.querySelectorAll<HTMLButtonElement>('[data-ctab]').forEach((b) => b.addEventListener('click', () => {
      audio.click();
      this.infantryTab = b.dataset.ctab as CountryId;
      saveCountryTab(this.infantryTab);
      this.infantryPanel(panel);
    }));
    this.bindMissionCards(panel, 'infantry');
  }

  /** `from`: the section the cards are in, where the briefing's Back button returns. */
  private bindMissionCards(panel: HTMLElement, from: Section): void {
    panel.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => {
      const sc = allScenarios().find((s) => s.id === b.dataset.m)!;
      this.briefing(sc, from);
    }));
  }

  private section(panel: HTMLElement, s: Section): void {
    if (s === 'story') {
      this.storyPanel(panel);
    } else if (s === 'play') {
      panel.innerHTML = `<h2>All battles</h2><p class="muted">Choose a battle. Each one can be played from either side against AI.</p>${this.missionCards(allScenarios().filter((x) => !x.test))}`;
      this.bindMissionCards(panel, 'play');
    } else if (s === 'infantry') {
      this.infantryPanel(panel);
    } else if (s === 'tanks' || s === 'aircraft') {
      const mode = s === 'tanks' ? 'tank' : 'aircraft';
      const text = {
        tank: 'Tank combat with angle-dependent armour penetration, ricochets, module and crew damage, gunner/driver/commander views.',
        aircraft: 'Flight with a six-degree-of-freedom model calibrated from each aircraft’s real performance, cockpit and external cameras.',
      }[mode];
      panel.innerHTML = `<h2>${s.toUpperCase()}</h2><p class="muted">${text}</p>${this.missionCards(allScenarios().filter((x) => x.mode === mode))}`;
      this.bindMissionCards(panel, s);
    } else if (s === 'missions') {
      panel.innerHTML = `<h2>Missions</h2>${SCENARIOS.map((sc) => `
        <h3>${esc(sc.title)} — ${esc(sc.subtitle)}</h3>
        <p><span class="tag">${esc(sc.date)}</span><span class="tag">${sc.mode}</span><span class="tag">Attacker: ${esc(sideName(sc.attacker, scenarioNations(sc)))}</span></p>
        <p class="muted">${esc(sc.historical)}</p>
        <button class="btn secondary" data-m="${sc.id}">Briefing</button>`).join('')}`;
      this.bindMissionCards(panel, 'missions');
    } else if (s === 'multiplayer') {
      this.multiplayerPanel(panel);
    } else if (s === 'vehicles') {
      this.vehicles(panel);
    } else if (s === 'settings') {
      this.settingsForm(panel);
    } else if (s === 'profile') {
      this.profilePanel(panel);
    } else if (s === 'shop') {
      this.shopPanel(panel);
    } else if (s === 'news') {
      this.newsPanel(panel);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Multiplayer: host or join a room, lobby, start
  // ------------------------------------------------------------------------------------------
  private room: Room | null = null;
  private roomOff: (() => void)[] = [];
  private mpError = '';
  private mpBusy = false;
  private mpScenario = 'battle-railway-town';
  private mpSide: Faction = Faction.Poland;
  private startedScenario: string | null = null;

  private multiplayerPanel(panel: HTMLElement): void {
    if (!configured()) {
      panel.innerHTML = `<h2>Multiplayer</h2><p class="warn">Online play needs the game's Supabase connection, which this build does not have. Nothing here works offline.</p>`;
      return;
    }
    const battles = infantryList(allScenarios());
    // side names come from the battle's nations (US vs Germany ...); a joiner does not know the battle yet: Allies / Axis
    const sidePick = (attr: string, cur: Faction, name: (f: Faction) => string): string => `<div class="faction-pick">${[Faction.Poland, Faction.Germany].map((f) => `<button class="card ${f === cur ? 'selected' : ''}" ${attr}="${f}"><div class="k">${esc(name(f))}</div></button>`).join('')}</div>`;
    const hostNations = scenarioNations(allScenarios().find((x) => x.id === this.mpScenario) ?? {});
    const teamName = (f: Faction): string => (f === Faction.Poland ? 'Allies' : 'Axis');
    const r = this.room;
    if (!r) {
      panel.innerHTML = `<h2>Multiplayer</h2>
        <p class="muted">Infantry battles with your friends over the internet, against the AI and each other. One player hosts: his machine runs the AI soldiers, tanks and objectives; everyone else joins with a five-letter code. Up to ${MAX_PLAYERS} players per game.</p>
        <p class="muted small">Your callsign: <b>${esc(profile.callsign)}</b> (change it in Player Profile).</p>
        ${this.mpError ? `<p class="warn">${esc(this.mpError)}</p>` : ''}
        <div class="mp-grid">
          <section class="mp-box"><h3>Host a game</h3>
            <label class="muted small">Battle</label>
            <select id="mp-scen">${battles.map((b) => `<option value="${b.id}" ${b.id === this.mpScenario ? 'selected' : ''}>${esc(b.title)} — ${esc(b.subtitle)}</option>`).join('')}</select>
            <label class="muted small">Your side</label>${sidePick('data-hs', this.mpSide, (f) => sideName(f, hostNations))}
            <button class="btn" id="mp-host" ${this.mpBusy ? 'disabled' : ''}>${this.mpBusy ? 'Connecting…' : 'Create game'}</button>
          </section>
          <section class="mp-box"><h3>Join a game</h3>
            <label class="muted small" for="mp-code">Code from the host</label>
            <input type="text" id="mp-code" maxlength="5" placeholder="ABCDE" style="text-transform:uppercase;letter-spacing:0.3em;font-size:22px;width:160px">
            <label class="muted small">Your side</label>${sidePick('data-js', this.mpSide, teamName)}
            <button class="btn" id="mp-join" ${this.mpBusy ? 'disabled' : ''}>${this.mpBusy ? 'Connecting…' : 'Join'}</button>
          </section>
        </div>
        <p class="muted small">Online traffic runs through the game's Supabase project (Realtime). Its free plan allows about 100 messages a second in total; each player sends five a second to every other player, so a game holds up to four players.</p>`;
      panel.querySelectorAll<HTMLButtonElement>('[data-hs],[data-js]').forEach((x) => x.addEventListener('click', () => {
        this.mpSide = Number(x.dataset.hs ?? x.dataset.js) as Faction;
        this.multiplayerPanel(panel);
      }));
      panel.querySelector<HTMLSelectElement>('#mp-scen')!.addEventListener('change', (e) => {
        this.mpScenario = (e.target as HTMLSelectElement).value;
        this.multiplayerPanel(panel); // side names follow the battle's nations
      });
      const go = (make: () => Promise<Room>): void => {
        this.mpBusy = true;
        this.mpError = '';
        this.multiplayerPanel(panel);
        make().then((room) => {
          this.mpBusy = false;
          this.enterRoom(room, panel);
        }).catch((e: Error) => {
          this.mpBusy = false;
          this.mpError = e.message;
          this.multiplayerPanel(panel);
        });
      };
      panel.querySelector('#mp-host')!.addEventListener('click', () => go(() => Room.create(profile.callsign, this.mpSide)));
      panel.querySelector('#mp-join')!.addEventListener('click', () => {
        const code = panel.querySelector<HTMLInputElement>('#mp-code')!.value.trim();
        if (code.length !== 5) {
          this.mpError = 'The code has five letters.';
          this.multiplayerPanel(panel);
          return;
        }
        go(() => Room.join(code, profile.callsign, this.mpSide));
      });
      return;
    }
    const sc = allScenarios().find((x) => x.id === this.mpScenario);
    const players = [...r.players.values()].sort((a, b) => Number(b.host) - Number(a.host));
    panel.innerHTML = `<h2>Multiplayer lobby</h2>
      <div class="mp-code"><span class="muted small">Game code</span><b>${esc(r.code)}</b><span class="muted small">Send this to your friends: Multiplayer → Join a game.</span></div>
      ${r.isHost ? `<p>Battle: <b>${esc(sc?.title ?? '')}</b> <span class="muted">${esc(sc?.subtitle ?? '')}</span></p>` : '<p class="muted">Waiting for the host to start the battle…</p>'}
      <table class="stats mp-players"><tr><th>Player</th><th>Side</th><th></th></tr>${players.map((p) => `<tr><td>${esc(p.name)}${p.id === r.me ? ' <span class="muted">(you)</span>' : ''}</td><td>${esc(sideName(p.side, scenarioNations(sc ?? {})))}</td><td>${p.host ? '<span class="tag">Host</span>' : ''}</td></tr>`).join('')}</table>
      <h3>Your side</h3>${sidePick('data-ls', r.mySide, (f) => sideName(f, scenarioNations(sc ?? {})))}
      <div class="row">${r.isHost ? `<button class="btn" id="mp-start">Start battle</button>` : ''}<button class="btn secondary" id="mp-leave">Leave</button></div>
      ${players.length > MAX_PLAYERS ? `<p class="warn">More than ${MAX_PLAYERS} players: expect lag and dropped messages on the free plan.</p>` : ''}`;
    panel.querySelectorAll<HTMLButtonElement>('[data-ls]').forEach((x) => x.addEventListener('click', () => {
      r.setSide(Number(x.dataset.ls) as Faction);
      this.mpSide = r.mySide;
      this.multiplayerPanel(panel);
    }));
    panel.querySelector('#mp-start')?.addEventListener('click', () => {
      if (!sc) return;
      this.startedScenario = sc.id;
      r.send('start', { scen: sc.id });
      this.act.startOnline(sc, r.mySide, r);
    });
    panel.querySelector('#mp-leave')!.addEventListener('click', () => {
      this.leaveRoom();
      this.multiplayerPanel(panel);
    });
  }

  private enterRoom(room: Room, panel: HTMLElement): void {
    this.room = room;
    this.startedScenario = null;
    const refresh = (): void => {
      if (this.room === room && document.body.contains(panel) && !this.startedScenario) this.multiplayerPanel(panel);
    };
    this.roomOff.push(room.onChange(() => {
      refresh();
      // somebody joined a battle that is already running: tell him which one
      if (room.isHost && this.startedScenario) room.send('start', { scen: this.startedScenario });
    }));
    this.roomOff.push(room.onMessage((m) => {
      if (m.t !== 'start' || room.isHost || this.startedScenario) return;
      const sc = allScenarios().find((x) => x.id === (m.d as { scen: string }).scen);
      if (!sc) return;
      this.startedScenario = sc.id;
      this.act.startOnline(sc, room.mySide, room);
    }));
    this.multiplayerPanel(panel);
  }

  /** Opens the Multiplayer page with a message (e.g. after the host left a battle). */
  /** Re-renders the main menu only if its landing page is showing (other sections keep what the player was doing). */
  refreshLanding(): void {
    if (this.root.querySelector('.menu-wrap.landing')) this.mainMenu();
  }

  /** A dismissible message over the current menu screen. */
  notice(msg: string): void {
    const el = document.createElement('div');
    el.className = 'menu-notice';
    el.setAttribute('role', 'alert');
    el.innerHTML = `<span>${esc(msg)}</span><button class="btn secondary" aria-label="Dismiss">OK</button>`;
    el.querySelector('button')!.addEventListener('click', () => el.remove());
    (this.screen ?? this.root).appendChild(el);
  }

  multiplayerNotice(msg: string): void {
    this.mpError = msg;
    this.mainMenu('multiplayer');
  }

  /** Leaves the current room (also called when an online battle is quit). */
  leaveRoom(): void {
    for (const f of this.roomOff.splice(0)) f();
    this.room?.leave();
    this.room = null;
    this.startedScenario = null;
  }

  // ------------------------------------------------------------------------------------------
  // Player profile and online account
  // ------------------------------------------------------------------------------------------
  private profilePanel(panel: HTMLElement, mode: 'signin' | 'register' | 'reset' = 'signin', msg = ''): void {
    const stats = `<table class="stats" style="max-width:520px;margin-top:12px">
      <tr><th>Kills</th><td>${profile.kills}</td></tr>
      <tr><th>Aircraft shot down</th><td>${profile.aircraftKills}</td></tr>
      <tr><th>Tanks knocked out</th><td>${profile.tankKills}</td></tr>
      <tr><th>Deaths</th><td>${profile.deaths}</td></tr>
      <tr><th>Missions won / played</th><td>${profile.missionsWon} / ${profile.missionsPlayed}</td></tr>
      <tr><th>Coins</th><td>${formatCoins(profile.coins)}</td></tr><tr><th>Coins earned (lifetime)</th><td>${formatCoins(profile.lifetimeCoins)}</td></tr>
      <tr><th>Story mode</th><td>${completed().length} / ${MISSIONS.length} missions</td></tr>
      <tr><th>Aircraft flown</th><td>${profile.aircraftFlown.length}</td></tr><tr><th>Vehicles driven</th><td>${profile.vehiclesUsed.length}</td></tr>
    </table>`;
    const callsign = `<div class="form" style="margin-top:12px"><label for="cs">Callsign</label><input type="text" id="cs" maxlength="20" value="${esc(profile.callsign)}" ${account.user ? 'disabled' : ''}></div>`;
    let accountHtml = '';
    if (!configured()) {
      accountHtml = `<div class="notice"><b>Online accounts are not set up in this build.</b> Your profile, settings, customisation and campaign progress are saved in this browser only. Registration and sign-in appear here once the game is connected to its account server.</div>`;
    } else if (!account.user) {
      accountHtml = `
        <div class="tabs"><button class="tab ${mode === 'signin' ? 'active' : ''}" data-am="signin">Sign in</button><button class="tab ${mode === 'register' ? 'active' : ''}" data-am="register">Create account</button><button class="tab ${mode === 'reset' ? 'active' : ''}" data-am="reset">Forgot password</button></div>
        <form class="form auth" id="auth" autocomplete="on">
          ${mode === 'register' ? '<label for="un">Username</label><input id="un" type="text" required minlength="3" maxlength="20" autocomplete="username">' : ''}
          <label for="em">Email</label><input id="em" type="email" required autocomplete="email">
          ${mode !== 'reset' ? `<label for="pw">Password</label><input id="pw" type="password" required minlength="8" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}">` : ''}
          <span></span><button class="btn" type="submit">${mode === 'signin' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset email'}</button>
        </form>
        <p class="muted small">Signing in keeps your progress, settings and customisation in your account and on every device you play on.</p>`;
    } else {
      const ago = account.lastSync ? `${Math.round((Date.now() - account.lastSync) / 1000)} s ago` : 'not yet';
      accountHtml = `
        <div class="notice ok"><b>Signed in as ${esc(account.username ?? '')}</b> (${esc(account.user.email ?? '')})<br>
          <span class="muted">${account.syncing ? 'Syncing…' : `Cloud save: last synced ${ago}`}</span>${account.error ? `<br><span class="warn">${esc(account.error)}</span>` : ''}</div>
        <div class="row"><button class="btn secondary" id="sync">Sync now</button><button class="btn secondary" id="out">Sign out</button></div>
        <h3>Friends</h3>
        <form class="row" id="addf" style="margin-top:6px"><input id="fname" type="text" placeholder="Username" maxlength="20" class="txt"><button class="btn secondary" type="submit">Send request</button></form>
        <div id="friends" class="muted small">Loading…</div>
        <p class="muted small">Parties and inviting friends into a battle will arrive with multiplayer.</p>`;
    }
    panel.innerHTML = `<h2>Player Profile</h2>${msg ? `<p class="${msg.startsWith('✓') ? 'okmsg' : 'warn'}">${esc(msg)}</p>` : ''}${accountHtml}<h3>Statistics</h3>${callsign}${stats}`;
    panel.querySelector<HTMLInputElement>('#cs')?.addEventListener('change', (e) => {
      profile.callsign = (e.target as HTMLInputElement).value.trim().slice(0, 20) || 'Kapral';
      saveProfile();
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-am]').forEach((b) => b.addEventListener('click', () => this.profilePanel(panel, b.dataset.am as typeof mode)));
    panel.querySelector<HTMLFormElement>('#auth')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = (id: string): string => panel.querySelector<HTMLInputElement>(`#${id}`)?.value.trim() ?? '';
      const err = mode === 'register' ? await register(v('em'), panel.querySelector<HTMLInputElement>('#pw')!.value, v('un'))
        : mode === 'reset' ? await resetPassword(v('em')) : await login(v('em'), panel.querySelector<HTMLInputElement>('#pw')!.value);
      const ok = mode === 'register' ? '✓ Account created. Check your email to confirm it, then sign in.' : mode === 'reset' ? '✓ If the address has an account, a reset link is on its way.' : '';
      if (panel.isConnected) this.profilePanel(panel, err ? mode : 'signin', err ?? ok);
    });
    panel.querySelector('#sync')?.addEventListener('click', () => void syncNow().then(() => panel.isConnected && this.profilePanel(panel)));
    panel.querySelector<HTMLButtonElement>('#out')?.addEventListener('click', (e) => {
      const force = (e.currentTarget as HTMLButtonElement).dataset.force === '1';
      void logout(force).then((warn) => {
        if (!panel.isConnected) return;
        if (!warn) { this.profilePanel(panel, 'signin', '✓ Signed out. Your progress stays in this browser.'); return; }
        // The upload failed: say so and let the player choose to sign out anyway.
        this.profilePanel(panel, 'signin', warn);
        const again = panel.querySelector<HTMLButtonElement>('#out');
        if (again) { again.textContent = 'Sign out anyway'; again.dataset.force = '1'; }
      });
    });
    panel.querySelector<HTMLFormElement>('#addf')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = await addFriend(panel.querySelector<HTMLInputElement>('#fname')!.value);
      if (panel.isConnected) this.profilePanel(panel, 'signin', err ?? '✓ Friend request sent.');
    });
    const fbox = panel.querySelector<HTMLElement>('#friends');
    if (fbox) {
      void listFriends().then((list) => {
        if (!fbox.isConnected) return;
        fbox.innerHTML = list.length ? `<table class="stats">${list.map((f) => `<tr><td>${esc(f.username)}</td><td>${f.status === 'accepted' ? `${f.kills} kills · ${f.missionsWon} wins` : f.status === 'pending-in' ? 'wants to be your friend' : 'request sent'}</td>
          <td>${f.status === 'pending-in' ? `<button class="btn secondary" data-acc="${f.id}">Accept</button>` : ''}<button class="btn secondary" data-rm="${f.id}">${f.status === 'accepted' ? 'Remove' : 'Cancel'}</button></td></tr>`).join('')}</table>` : 'No friends yet.';
        fbox.querySelectorAll<HTMLButtonElement>('[data-acc]').forEach((b) => b.addEventListener('click', () => void acceptFriend(b.dataset.acc!).then(() => this.profilePanel(panel))));
        fbox.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach((b) => b.addEventListener('click', () => void removeFriend(b.dataset.rm!).then(() => this.profilePanel(panel))));
      });
    }
  }

  private vehicles(panel: HTMLElement): void {
    const air = AIRCRAFT.map((a) => {
      const ae = aeroFor(a);
      return `<tr><td>${esc(a.name)}</td><td>${factionName(a.side)}</td><td>${a.role}</td><td>${a.maxSpeedKmh} @ ${a.maxSpeedAltitude} m</td>
        <td>${Math.round(a.maxTakeoffMass / a.wingArea)} kg/m²</td><td>${a.crew}</td><td>${a.guns.length + a.gunners.length}</td><td>${ae.cd0.toFixed(3)}</td></tr>`;
    }).join('');
    const tanks = TANKS.map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(COUNTRIES[tankNation(t)].name)}</td><td>${t.massT} t</td><td>${t.maxRoadKmh} km/h</td>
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
        </div>
        <p class="muted small"><kbd>F10</kbd> - fullscreen on / off (menu and battle). The game starts in the browser window. Fullscreen also locks the keyboard in Chrome and Edge, so Ctrl+W (crouch + forward) cannot close the tab; hold Esc or press F10 to leave it. In a window, browsers reserve Ctrl+W: rebind crouch or use C.</p>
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
        <div><h3>Fixed keys</h3><table class="stats binds">${FIXED_KEYS.map((f) => `<tr><th>${esc(f.label)}</th><td><span class="keycap">${esc(f.key)}</span></td></tr>`).join('')}</table></div>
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
      if (!waiting || !box.isConnected || code === 'F10') return;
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
  private storyTab: 'campaign' | 'library' = 'campaign';
  private storyCountry: CountryId | null = null;

  private storyPanel(panel: HTMLElement): void {
    const tabs = `<div class="tabs story-tabs"><button class="tab ${this.storyTab === 'campaign' ? 'active' : ''}" data-stab="campaign">The September Campaign</button><button class="tab ${this.storyTab === 'library' ? 'active' : ''}" data-stab="library">Battles of the war, 1939–1945</button></div>`;
    const wireTabs = (): void => panel.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((b) => b.addEventListener('click', () => {
      this.storyTab = b.dataset.stab as 'campaign' | 'library';
      this.storyPanel(panel);
    }));
    if (this.storyTab === 'library') {
      this.battleLibrary(panel, tabs);
      wireTabs();
      return;
    }
    const done = completed();
    panel.innerHTML = `<h2>Story Mode</h2>${tabs}
      <div class="story-head"><div><div class="story-title">${esc(CAMPAIGN_TITLE)}</div>
        <p class="muted">Seven infantry missions from the first morning to the last battle, played from the Polish side. The people are fictional; dates, places and events in the historical notes are real. Missions that invent an action say so.</p></div>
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
    wireTabs();
  }

  /**
   * The battle library: every battle of the planned campaign, by year, with the national matchups
   * that really fought there. Only battles marked playable can be started; the rest say so.
   */
  private battleLibrary(panel: HTMLElement, tabs: string): void {
    const cf = this.storyCountry;
    const done = completed();
    const vs = (a: CountryId, b: CountryId): string => `<span class="mu">${flagSvg(a)}<span>${esc(COUNTRIES[a].name)}</span><i>vs</i>${flagSvg(b)}<span>${esc(COUNTRIES[b].name)}</span></span>`;
    const card = (bt: BattleDef): string => {
      const playable = bt.status === 'playable';
      const ms = (bt.missions ?? []).map((id) => findMission(id)).filter((x): x is CampaignMission => !!x);
      return `<div class="bcard ${playable ? 'playable' : ''}">
        <div class="bhead"><div><b>${esc(bt.name)}</b><div class="muted small">${esc(bt.dates)} · ${esc(bt.place)}</div></div>
          <span class="tag ${playable ? 'ok' : ''}">${playable ? 'Playable' : 'In development'}</span></div>
        <div class="matchups">${bt.matchups.map((mu) => `<div>${vs(mu.sides[0], mu.sides[1])}${mu.note ? `<span class="muted small"> · ${esc(mu.note)}</span>` : ''}</div>`).join('')}</div>
        <p class="small">${esc(bt.history)}</p>
        ${bt.infantryAngle ? `<p class="small muted"><b>As an infantryman:</b> ${esc(bt.infantryAngle)}</p>` : ''}
        ${ms.length ? `<div class="row" style="margin:6px 0 0">${ms.map((m) => {
          const i = MISSIONS.indexOf(m);
          const open = isUnlocked(i);
          return `<button class="btn ${open ? '' : 'secondary'}" data-bm="${m.id}" ${open ? '' : 'disabled'}>${esc(m.title)}${done.includes(m.id) ? ' ✓' : open ? '' : ' (locked)'}</button>`;
        }).join('')}</div>` : ''}
        ${(bt.battles ?? []).length ? `<div class="row" style="margin:6px 0 0">${(bt.battles ?? []).map((id) => allScenarios().find((x) => x.id === id)).filter((x): x is ScenarioDef => !!x)
          .map((sc) => `<button class="btn" data-bt="${sc.id}">${esc(sc.title)}</button>`).join('')}</div>` : ''}
      </div>`;
    };
    const years = battlesByYear().map(([y, list]) => [y, cf ? list.filter((bt) => bt.matchups.some((mu) => mu.sides.includes(cf))) : list] as const).filter(([, l]) => l.length);
    const total = BATTLES.length, ready = BATTLES.filter((b) => b.status === 'playable').length;
    panel.innerHTML = `<h2>Story Mode</h2>${tabs}
      <p class="muted">${total} battles of the Second World War in the order they were fought, each with the countries that really fought there. Story Mode is infantry only: battles fought mainly at sea or in the air are told from the ground. ${ready} are playable now; the others are being built one at a time to the same standard.</p>
      <div class="countries"><button class="cchip ${cf ? '' : 'active'}" data-cty="">All countries</button>${(Object.keys(COUNTRIES) as CountryId[]).map((id) => `<button class="cchip ${cf === id ? 'active' : ''}" data-cty="${id}">${flagSvg(id, 24, 16)}${esc(COUNTRIES[id].name)}</button>`).join('')}</div>
      ${years.map(([y, list]) => `<div class="year"><div class="yr">${y}</div><div class="bcards">${list.map(card).join('')}</div></div>`).join('')}`;
    panel.querySelectorAll<HTMLButtonElement>('[data-cty]').forEach((b) => b.addEventListener('click', () => {
      this.storyCountry = (b.dataset.cty || null) as CountryId | null;
      this.storyPanel(panel);
    }));
    panel.querySelectorAll<HTMLButtonElement>('[data-bt]').forEach((b) => b.addEventListener('click', () => {
      const sc = allScenarios().find((x) => x.id === b.dataset.bt);
      if (sc) this.briefing(sc, 'story');
    }));
    panel.querySelectorAll<HTMLButtonElement>('[data-bm]').forEach((b) => b.addEventListener('click', () => this.storyBriefing(findMission(b.dataset.bm!)!)));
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
    const out = sc.zones.map((z) => `${faction === sc.attacker ? 'Capture' : 'Hold'} ${z.name.replace(/^The /, 'the ')}`);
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
        <p class="coins-earned">${esc(tallySummary(coinTally(b)))}</p>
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
  /** `from`: the menu section Back returns to (none: the landing page). */
  briefing(sc: ScenarioDef, from?: Section): void {
    let faction = sc.playable[0];
    const render = (): void => {
      const objectives = sc.mode === 'aircraft'
        ? faction === Faction.Poland
          ? ['Intercept the bomber formation before the target.', 'Shoot down at least four bombers.', 'Do not let three bombers release over the railway junction.']
          : ['Escort the bombers to the railway junction.', 'Three bombers must complete their bomb run.', 'Keep the Polish P.11c fighters off the bombers.']
        : sc.zones.map((z, i) => `${i + 1}. ${faction === sc.attacker ? 'Capture' : 'Hold'} ${z.name.replace(/^The /, 'the ')}`);
      // the "secret" stamp in the languages of the two armies of this battle
      const SECRET: Partial<Record<string, string>> = { PL: 'TAJNE', DE: 'GEHEIM', SU: 'СЕКРЕТНО', US: 'SECRET', UK: 'SECRET', CA: 'SECRET', FR: 'SECRET', JP: '極秘', IT: 'SEGRETO', FI: 'SALAINEN', NO: 'HEMMELIG' };
      const sn = scenarioNations(sc);
      const stamp = [...new Set([Faction.Poland, Faction.Germany].map((f) => SECRET[nationOf(f, sn)] ?? 'SECRET'))].join(' / ');
      const el = this.mount(`
        <div class="briefing">
          <div class="doc" data-stamp="${esc(stamp)}">
            <h2>${esc(sc.title.toUpperCase())}</h2>
            <div class="date">${esc(sc.date)} · ${esc(sc.subtitle)}</div>
            <p>${esc(sc.briefing[faction])}</p>
            <h3 style="font-family:var(--stencil);font-weight:400;letter-spacing:.08em">Objectives</h3>
            <ol>${objectives.map((o) => `<li>${esc(o.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol>
            <p><b>${faction === sc.attacker ? 'You are attacking.' : 'You are defending.'}</b> Time limit ${Math.round(sc.timeLimitS / 60)} minutes.</p>
            <div class="hist">${esc(sc.historical)}</div>
          </div>
          <div class="side">
            <div class="faction-pick">${sc.playable.map((f) => `<button class="card ${f === faction ? 'selected' : ''}" data-f="${f}"><div class="k">${flagSvg(nationOf(f, scenarioNations(sc)), 24, 16)} ${esc(sideArmy(f, scenarioNations(sc)).toUpperCase())}</div><div class="s">${esc(sideName(f, scenarioNations(sc)))}</div></button>`).join('')}</div>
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
      el.querySelector('#back')!.addEventListener('click', () => this.mainMenu(from));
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
    // labels placed beside their circle where they overlap no label already drawn (objectives close together, as at
    // Stalingrad, would otherwise print over each other)
    const placed: [number, number, number, number][] = [];
    sc.zones.forEach((z, i) => {
      g.strokeStyle = '#b3262b';
      g.lineWidth = 2;
      g.beginPath();
      const cx = px(z.x), cy = pz(z.z), r = Math.max(5, z.radius / sx);
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#f1e8cf';
      const text = `${i + 1} ${z.name}`, tw = g.measureText(text).width, th = 12;
      const spots: [number, number][] = [[cx + 8, cy - 6], [cx + 8, cy + r + 12], [cx - tw - 8, cy - 6], [cx + 8, cy - r - 4], [cx - tw / 2, cy + r + 12], [cx - tw - 8, cy + r + 12]];
      const fits = ([x, y]: [number, number]): boolean => x >= 2 && x + tw <= W - 2 && y - th >= 0 && y <= H - 2
        && !placed.some(([a, b2, w2, h2]) => x < a + w2 && x + tw > a && y - th < b2 && y > b2 - h2)
        && !sc.zones.some((o) => {
          // nor across another objective's circle
          if (o === z) return false;
          const ox = px(o.x), oy = pz(o.z), orr = Math.max(5, o.radius / sx);
          const qx = Math.max(x, Math.min(ox, x + tw)), qy = Math.max(y - th, Math.min(oy, y));
          return Math.hypot(qx - ox, qy - oy) < orr;
        });
      const [lx, ly] = spots.find(fits) ?? spots[0];
      placed.push([lx, ly, tw, th]);
      g.fillText(text, lx, ly);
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
    const KIND: Record<string, string> = { base: 'Main base', fob: 'Forward post', position: 'Position', village: 'Village', airfield: 'Airfield', staging: 'Staging area', boat: 'Landing craft (LCVP) from offshore' };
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
        const sp = b.spawnsFor(faction).find((x) => x.def.id === spawnId);
        const pool = spawnVehicles(faction, !sp || sp.def.kind === 'base' || sp.def.kind === 'staging' || sp.def.kind === 'airfield' ? 'base' : 'forward');
        if (vehicle && !pool.includes(vehicle) && !isDeployTank(faction, vehicle)) vehicle = undefined;
        const tankWait = b.tankCooldown();
        const tankNote = (() => {
          if (!isDeployTank(faction, vehicle)) return '';
          const t = findTank(vehicle);
          return `<p class="muted small"><b>${esc(t.name)}</b>: ${esc(t.note)} Crew ${t.crew.length}, ${t.armor.hullFront}/${t.armor.hullSide}/${t.armor.hullRear} mm armour, ${t.maxRoadKmh} km/h. You start in it at the spawn point; get out and you are a ${esc(CLASS_NAMES[cls].toLowerCase())} again.${tankWait > 0 ? ` <span class="warn">Next tank ready in ${Math.ceil(tankWait)} s (you deploy on foot before that).</span>` : ''}</p>`;
        })();
        const tankIds = deployTanks(faction);
        const tanks = !tankIds.length ? '' : `<h3 style="margin-top:14px">Spawn in a tank</h3><div class="cards transport">${tankIds.map((id) => {
          const t = findTank(id);
          return `<button class="card ${vehicle === id ? 'selected' : ''}" data-tv="${id}"><div class="k">${esc(t.name)}</div><div class="s">${t.massT} t · ${t.armor.hullFront} mm front · ${esc(t.gunName ?? 'MG only')}</div></button>`;
        }).join('')}</div>${tankNote}`;
        const kindName: Record<string, string> = { bicycle: 'Bicycle', motorcycle: 'Motorcycle', car: 'Car', truck: 'Lorry' };
        const transport = !pool.length ? '' : `<h3 style="margin-top:14px">Transport</h3><div class="cards transport"><button class="card ${!vehicle ? 'selected' : ''}" data-tv=""><div class="k">On foot</div><div class="s">Walk from the spawn point</div></button>${pool.map((id) => {
          const w = findWheeled(id);
          return `<button class="card ${vehicle === id ? 'selected' : ''}" data-tv="${id}"><div class="k">${esc(w.name)}</div><div class="s">${kindName[w.kind]} · ${w.seats.length} seat${w.seats.length > 1 ? 's' : ''} · ${w.maxRoadKmh} km/h</div></button>`;
        }).join('')}</div>${vehicle && pool.includes(vehicle) ? `<p class="muted small">${esc(findWheeled(vehicle).note)}</p>` : `<p class="muted small">${sp && pool.length < 4 ? 'Forward positions have bicycles and motorcycles; cars and lorries wait at the main base.' : ''}</p>`}`;
        detail = `<div class="k" style="font-family:var(--stencil);font-size:20px;letter-spacing:.08em">${CLASS_NAMES[cls]}</div>
          <p>${esc(l.notes)}</p>
          <p><b>${esc(w.name)}</b><br>${w.mode === 'bolt' ? 'Bolt action' : w.mode === 'auto' ? 'Automatic' : w.mode === 'semi' ? 'Semi-automatic' : 'Single shot'} · ${w.magazine} rounds · ${w.muzzleVelocity} m/s<br>
          ${esc(findMunition(w.munition).name)}</p>
          ${l.secondary ? `<p><b>${esc(findWeapon(l.secondary).name)}</b></p>` : ''}
          <p class="muted">Bandages ${l.bandages}${l.medKits ? ` · Medical kits ${l.medKits}` : ''}${l.repairKits ? ` · Repair kits ${l.repairKits}` : ''}</p>${transport}${tanks}`;
      } else if (sc.mode === 'tank') {
        cards = tanks1939(faction).map((t) => `<button class="card ${t.id === vehicle ? 'selected' : ''}" data-v="${t.id}"><div class="k">${esc(t.name)}</div><div class="s">${t.massT} t · ${t.armor.hullFront} mm front · ${esc(t.gunName ?? 'MG only')}</div></button>`).join('');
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
          <div class="muted">${esc(sc.title)} · ${sideName(faction)} · Tickets ${b.mission.tickets[faction]}</div></div>
          <div class="respawn" id="rs">${wait > 0 ? `Ready in ${Math.ceil(wait)} s` : ''}</div></div>
          <div class="loadout"><div><div class="cards" style="margin-top:0">${cards}</div>
            ${b.spawns.length ? `<h3 class="spawn-h">Spawn point</h3><div class="spawn-row"><div class="cards spawns" id="spawns">${spawnList()}</div><canvas class="deploy-map" id="dmap"></canvas></div>` : ''}</div><div class="detail">${detail}
            <div class="row"><button class="btn" id="dep">Deploy</button>${firstDeploy ? '' : '<button class="btn secondary" id="menu">Quit</button>'}</div></div></div>
        </div>`, 'screen solid');
      el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((x) => x.addEventListener('click', () => { cls = Number(x.dataset.c) as InfantryClass; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.addEventListener('click', () => { vehicle = x.dataset.v; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => x.addEventListener('click', () => { airStart = x.dataset.a === '1'; render(); }));
      el.querySelectorAll<HTMLButtonElement>('[data-tv]').forEach((x) => x.addEventListener('click', () => { vehicle = x.dataset.tv || undefined; render(); }));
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
   * Supply crate: the crate's stock on the left, what you carry on the right. Click an item in the
   * crate to take one (Shift: as many as fit), click one of yours to put it back. Taking an item
   * changes only that item; the battle keeps running behind the screen.
   */
  crate(s: Soldier, crate: SupplyCrate, onChange: (kind: ItemKind | 'none') => void, onClose: () => void): void {
    const stock = crate.stock;
    let focus: { kind: ItemKind; id: string } | null = null;
    let msg = '';
    let msgBad = false;
    const kindName: Record<ItemKind, string> = { weapon: 'Weapons', ammo: 'Ammunition', grenade: 'Grenades', bandage: 'Medical', medkit: 'Medical', repairkit: 'Tools', binoculars: 'Optics' };
    const CAT: Record<string, string> = { rifle: 'Rifle', sniper: 'Scoped rifle', smg: 'Submachine gun', lmg: 'Light machine gun', mg: 'Machine gun', atRifle: 'Anti-tank rifle', launcher: 'Anti-tank launcher', pistol: 'Pistol' };
    const detail = (kind: ItemKind, id: string): string => {
      const info = itemInfo(kind, id);
      if (kind === 'weapon') {
        const w = findWeapon(id);
        const rows: [string, string][] = [
          ['Country', countryOf(w)], ['Type', CAT[w.category] ?? w.category], ['Cartridge', findMunition(w.munition).name],
          ['Magazine', `${w.magazine} rounds`], ['Action', fireModeName(w)], ['Muzzle velocity', `${w.muzzleVelocity} m/s`],
          ...(w.mode === 'auto' ? [['Rate of fire', `${w.rpm} rounds/min`] as [string, string]] : []), ['Weight', `${w.weightKg} kg`], ['Length', `${Math.round(w.lengthM * 100)} cm`],
        ];
        return `<h3>${esc(info.name)}</h3><table class="inv-stats">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table><p>${esc(info.description)}</p>`;
      }
      return `<h3>${esc(info.name)}</h3><table class="inv-stats"><tr><th>Unit</th><td>${esc(info.unit)}</td></tr><tr><th>Weight</th><td>${info.weightKg} kg</td></tr></table><p>${esc(info.description)}</p>`;
    };
    const tile = (kind: ItemKind, id: string, count: string, label: string, attrs: string, why: string | null, extra = ''): string =>
      `<button class="inv-tile ${why ? 'blocked' : ''} ${focus && focus.kind === kind && focus.id === id ? 'focus' : ''}" ${attrs} data-fk="${kind}" data-fi="${id}" title="${esc(why ?? '')}">
        <span class="ico ${kind === 'weapon' ? 'wide' : ''}">${itemIcon(kind, id)}</span><span class="lbl">${esc(label)}</span>${count ? `<span class="cnt">${count}</span>` : ''}${extra}</button>`;
    const shortName = (n: string): string => n.replace('Karabinek', 'Kbk').replace('Karabiner', 'Kar').replace('Karabin', 'Kb').replace(' (scoped)', ' (sc.)');
    const render = (): void => {
      const kg = carriedKg(s);
      // ---- crate side, grouped
      const groups = new Map<string, string[]>();
      stock.forEach((st, i) => {
        if (st.count <= 0 && st.full <= 0) return;
        const g = kindName[st.kind];
        const why = cannotTake(s, st);
        const info = itemInfo(st.kind, st.id);
        const label = st.kind === 'weapon' ? shortName(info.name) : st.kind === 'ammo' ? info.name.replace('7.92x57 ', '').replace('9x19 Parabellum', '9 mm Para') : info.name;
        groups.set(g, [...(groups.get(g) ?? []), tile(st.kind, st.id, `×${st.count}`, label, `data-take="${i}"`, why)]);
      });
      // ---- your side
      const wTile = (idx: number): string => {
        const w = s.weapons[idx];
        if (!w) return `<div class="inv-tile empty"><span class="num">${idx + 1}</span><span class="lbl">${idx === 0 ? 'Long arm' : 'Sidearm'}</span></div>`;
        return tile('weapon', w.spec.id, `${w.ammo}/${w.reserve}`, shortName(w.spec.name), `data-back="weapon:${idx}"`, null, `<span class="num">${idx + 1}</span>`);
      };
      const has = (n: number, k: ItemKind, id: string, label: string, count: number, back: string): string => count > 0
        ? tile(k, id, `×${count}`, label, `data-back="${back}"`, null, `<span class="num">${n}</span>`)
        : `<div class="inv-tile empty"><span class="num">${n}</span><span class="lbl">${esc(label)}</span></div>`;
      const kit = s.repairKits > 0 ? has(5, 'repairkit', '', 'Repair kit', s.repairKits, 'repairkit') : has(5, 'medkit', '', 'Medical kit', s.medKits, 'medkit');
      const pouches = s.weapons.map((w, i) => {
        const max = maxReserve(w.spec);
        return `<button class="pouch" data-back="ammo:${i}" title="Click: put one packet back · Shift: all"><span>${esc(shortName(w.spec.name))}</span><span class="muted">${esc(findMunition(w.munition.id).name)}</span>
          <span class="pbar"><i style="width:${Math.round((w.reserve / max) * 100)}%"></i></span><b>${w.reserve}/${max}</b></button>`;
      }).join('');
      const f = focus;
      const el = this.mount(`
        <div class="inv">
          <div class="inv-head">
            <div><h2>SUPPLY CRATE</h2><div class="muted">${esc(crate.name)} · ${esc(CLASS_NAMES[s.cls])} · ${sideName(s.faction)}${crate.main ? ' · resupplied from the rear' : ''}</div></div>
            <div class="inv-weight ${kg > CARRY.maxKg - 2 ? 'warn' : ''}"><span>Load</span><span class="pbar"><i style="width:${Math.min(100, (kg / CARRY.maxKg) * 100).toFixed(0)}%"></i></span><b>${kg.toFixed(1)} / ${CARRY.maxKg} kg</b></div>
          </div>
          <div class="inv-body">
            <section class="inv-col"><h4>IN THE CRATE</h4>${[...groups].map(([g, tiles]) => `<div class="inv-group"><div class="gname">${g}</div><div class="inv-grid">${tiles.join('')}</div></div>`).join('')}</section>
            <section class="inv-detail">${f ? `${f.kind === 'weapon' && hasWeaponModel(f.id) ? '<canvas class="inv-viewer"></canvas>' : `<div class="inv-bigicon ${f.kind === 'weapon' ? 'wide' : ''}">${itemIcon(f.kind, f.id)}</div>${f.kind === 'weapon' ? '<div class="muted small">3D model of this weapon not made yet</div>' : ''}`}${detail(f.kind, f.id)}` : '<p class="muted">Point at an item to see it here.</p>'}</section>
            <section class="inv-col you"><h4>YOUR KIT</h4>
              <div class="inv-hotbar">${wTile(0)}${wTile(1)}${has(3, 'grenade', s.grenadeId, findGrenade(s.grenadeId).name.replace('Granat ', '').replace('Stielhandgranate', 'Stielhgr.'), s.grenades, 'grenade')}${has(4, 'bandage', '', 'Dressings', s.bandages, 'bandage')}${kit}${has(6, 'binoculars', '', 'Binoculars', s.binoculars ? 1 : 0, 'binoculars')}</div>
              <h4>POUCHES</h4><div class="pouches">${pouches}</div>
            </section>
          </div>
          <div class="inv-foot">
            <div class="inv-msg ${msgBad ? 'bad' : ''}">${esc(msg)}</div>
            <div class="row" style="margin:0"><button class="btn" id="fill">Fill ammunition</button><button class="btn secondary" id="close">Close (Esc)</button></div>
            <div class="muted small">Click: take one · Shift+click: take all that fit · click your own item to put it back · ${esc(keyName('drop'))} in battle drops the item in hand</div>
          </div>
        </div>`, 'screen crate-screen');
      if (f && f.kind === 'weapon' && hasWeaponModel(f.id)) {
        this.viewer.show(f.id);
        this.viewer.attach(el.querySelector<HTMLCanvasElement>('.inv-viewer')!);
      } else this.viewer.detach();
      const say = (r: { ok: boolean; reason?: string; moved?: number }, okText: string): void => {
        msg = r.ok ? okText : r.reason ?? '';
        msgBad = !r.ok;
      };
      el.querySelectorAll<HTMLElement>('[data-fk]').forEach((t) => t.addEventListener('mouseenter', () => {
        const k = t.dataset.fk as ItemKind, id = t.dataset.fi ?? '';
        if (focus && focus.kind === k && focus.id === id) return;
        focus = { kind: k, id };
        render();
      }));
      el.querySelectorAll<HTMLElement>('[data-take]').forEach((t) => t.addEventListener('click', (e) => {
        const i = Number(t.dataset.take);
        const st = stock[i];
        const before = s.weapons.map((w) => w.spec.name);
        const r = e.shiftKey ? takeMany(s, stock, i) : takeOne(s, stock, i);
        const name = itemInfo(st.kind, st.id).name;
        const swapped = st.kind === 'weapon' && r.ok ? before.find((n) => !s.weapons.some((w) => w.spec.name === n)) : undefined;
        say(r, `Took ${r.moved && r.moved > 1 ? `${r.moved} × ` : ''}${name}${swapped ? ` · your ${swapped} is back in the crate` : ''}`);
        if (r.ok) onChange(st.kind);
        render();
      }));
      el.querySelectorAll<HTMLElement>('[data-back]').forEach((t) => t.addEventListener('click', (e) => {
        const [k, idx] = (t.dataset.back ?? '').split(':');
        const what = (k === 'weapon' || k === 'ammo' ? { kind: k, index: Number(idx) } : { kind: k }) as Returnable;
        const r = putBack(s, stock, what, e.shiftKey);
        say(r, `Put back ${r.moved && r.moved > 1 ? `${r.moved} × ` : ''}${k === 'ammo' ? 'packet of cartridges' : k === 'weapon' ? 'weapon' : itemInfo(k as ItemKind, '').name.toLowerCase()}`);
        if (r.ok) onChange(k as ItemKind);
        render();
      }));
      el.querySelector('#fill')!.addEventListener('click', () => {
        const n = fillAmmo(s, stock);
        say(n ? { ok: true } : { ok: false, reason: 'Pouches already full, or no matching ammunition in this crate' }, `Took ${n} packet${n === 1 ? '' : 's'} of cartridges`);
        if (n) onChange('ammo');
        render();
      });
      el.querySelector('#close')!.addEventListener('click', () => {
        this.viewer.detach();
        onClose();
      });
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
        <div class="muted">${zone ? `Objective: <b>${esc(zone.name)}</b> · ` : ''}${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} left · ${sideName(faction)} tickets ${b.mission.tickets[faction]}</div>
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
        <p class="muted small"><kbd>F10</kbd> fullscreen on / off · <kbd>Esc</kbd> pause</p>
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
        <p>${esc(sideName(r.winner))} won: ${esc(r.reason)}</p>
        <table class="stats" style="max-width:420px;margin:20px auto">
          <tr><th>Your kills</th><td>${b.stats.kills}</td></tr><tr><th>Deaths</th><td>${b.stats.deaths}</td></tr>
          <tr><th>Shots fired</th><td>${b.stats.shots}</td></tr><tr><th>Kills per shot</th><td>${acc}%</td></tr>
          <tr><th>Mission time</th><td>${Math.floor(b.mission.elapsed / 60)} min ${Math.round(b.mission.elapsed % 60)} s</td></tr>
        </table>
        <p class="coins-earned">${esc(tallySummary(coinTally(b)))}</p>
        <div class="row" style="justify-content:center"><button class="btn" id="a">Play again</button><button class="btn secondary" id="m">Main menu</button></div>
      </div>`, 'screen');
    el.querySelector('#a')!.addEventListener('click', onAgain);
    el.querySelector('#m')!.addEventListener('click', () => this.act.quitToMenu());
  }
}
