// Online accounts (Supabase): registration, login, password reset, cloud saves synced with the
// local ones, public profile statistics and friends. Configured only through the build-time
// environment variables VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (the public, row-level-
// security-protected key). No service-role key is ever used in the browser.
// Without them, accounts are reported as "not configured" and the game stays fully local.
import { createClient, Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  campaignSave, customization, defaultSave, type Profile, type Reward, migrateProfileCoins, onSaved, profile, sanitizeCoins, saveCampaign, saveCustomization, saveProfile, saveSettings, settings,
} from '../core/settings';

type Kind = 'settings' | 'profile' | 'custom' | 'campaign';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const client: SupabaseClient | null = URL && KEY ? createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

export const configured = (): boolean => client !== null;

export interface AccountState {
  user: User | null;
  username: string | null;
  syncing: boolean;
  lastSync: number | null;
  error: string | null;
}

export const account: AccountState = { user: null, username: null, syncing: false, lastSync: null, error: null };
const changeListeners: (() => void)[] = [];
export const onAccountChange = (l: () => void): void => {
  changeListeners.push(l);
};
const changed = (): void => changeListeners.forEach((l) => l());

// Local "last changed" times decide which side wins when syncing.
const STAMP_KEY = 'ww2.syncStamps';
/** Id of the account the local saves and stamps belong to ('' = never synced: guest progress). */
const OWNER_KEY = 'ww2.syncOwner';
const stamps: Record<string, number> = (() => {
  try {
    return JSON.parse(localStorage.getItem(STAMP_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
})();
const saveStamps = (): void => {
  try {
    localStorage.setItem(STAMP_KEY, JSON.stringify(stamps));
  } catch {
    /* storage unavailable */
  }
};
const readOwner = (): string => {
  try {
    return localStorage.getItem(OWNER_KEY) ?? '';
  } catch {
    return '';
  }
};
const writeOwner = (id: string): void => {
  try {
    localStorage.setItem(OWNER_KEY, id);
  } catch {
    /* storage unavailable */
  }
};

const LOCAL: Record<Kind, () => object> = { settings: () => settings, profile: () => profile, custom: () => customization, campaign: () => campaignSave };
const SAVE: Record<Kind, () => void> = { settings: saveSettings, profile: saveProfile, custom: saveCustomization, campaign: saveCampaign };

let applyingCloud = false;
let pushTimer = 0;
let retryDelay = 0;
const dirty = new Set<Kind>();
/** The account whose first sync has finished in this page; nothing is pushed for anyone else. */
let syncedUser: string | null = null;

/** Save locally without stamping the save as a new local change. */
function saveQuietly(kind: Kind): void {
  applyingCloud = true;
  try {
    SAVE[kind]();
  } finally {
    applyingCloud = false;
  }
}

/** Replace a save object's contents (keys the new data lacks are removed). */
function replaceContents(target: object, data: object): void {
  const t = target as Record<string, unknown>;
  for (const k of Object.keys(t)) delete t[k];
  Object.assign(t, data);
}

const schedulePush = (ms: number): void => {
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void pushDirty(), ms);
};

onSaved((what) => {
  if (applyingCloud) return;
  stamps[what] = Date.now();
  saveStamps();
  if (!client || !account.user) return;
  dirty.add(what);
  schedulePush(2500);
});

if (typeof window !== 'undefined') window.addEventListener('online', () => { if (dirty.size) void pushDirty(); });

/** Upload the changed saves. Returns false if something is still waiting to be uploaded. */
async function pushDirty(): Promise<boolean> {
  if (!client || !account.user) return dirty.size === 0;
  // Before this account's first sync has finished, local data may be stale or another player's.
  if (syncedUser !== account.user.id) return dirty.size === 0;
  window.clearTimeout(pushTimer);
  const kinds = [...dirty];
  dirty.clear();
  const rows = kinds.map((kind) => ({ user_id: account.user!.id, kind, data: LOCAL[kind](), updated_at: new Date(stamps[kind] ?? Date.now()).toISOString() }));
  if (!rows.length) return true;
  const { error } = await client.from('player_data').upsert(rows);
  if (error) {
    // Keep the kinds for the next attempt (and anything saved meanwhile), retry with backoff.
    for (const k of kinds) dirty.add(k);
    account.error = `Cloud save failed: ${error.message}. Retrying…`;
    retryDelay = Math.min(300_000, retryDelay ? retryDelay * 2 : 5000);
    schedulePush(retryDelay);
    changed();
    return false;
  }
  retryDelay = 0;
  account.error = null;
  account.lastSync = Date.now();
  if (kinds.includes('profile') || kinds.includes('campaign')) await pushStats();
  changed();
  return true;
}

/** False once the live database said it has no coins columns (schema.sql migration not run yet). */
let coinColumns = true;

async function pushStats(): Promise<void> {
  if (!client || !account.user) return;
  const base = {
    kills: profile.kills, deaths: profile.deaths, aircraft_kills: profile.aircraftKills, tank_kills: profile.tankKills,
    missions_won: profile.missionsWon, missions_played: profile.missionsPlayed,
    campaign_progress: (campaignSave.completed.september1939 ?? []).length, updated_at: new Date().toISOString(),
  };
  if (coinColumns) {
    const { error } = await client.from('profiles').update({ ...base, coins: profile.coins, lifetime_coins: profile.lifetimeCoins }).eq('id', account.user.id);
    if (!error) return;
    // An older database without the coins columns: keep the coins locally (they still travel in the
    // synced profile save) and update the other statistics without them.
    if (!/coins|column|schema/i.test(error.message)) return;
    coinColumns = false;
  }
  await client.from('profiles').update(base).eq('id', account.user.id);
}

/**
 * Coins and rewards granted by the game's admin live in their own columns of the player's
 * profiles row (granted_coins, granted_rewards), which the game never writes, so no save can
 * overwrite them. Each grant is added once: grantsApplied remembers the total already added.
 */
export function applyGrants(grantedCoins: number, grantedRewards: Reward[] | null | undefined): boolean {
  let changedAny = false;
  const delta = (grantedCoins ?? 0) - (profile.grantsApplied ?? 0);
  if (delta > 0) {
    profile.coins = (profile.coins ?? 0) + delta;
    profile.lifetimeCoins = (profile.lifetimeCoins ?? 0) + delta;
    profile.grantsApplied = grantedCoins;
    changedAny = true;
  }
  const have = new Set([...(profile.rewards ?? []).map((r) => r.id), ...(profile.collectedRewards ?? [])]);
  const fresh = (grantedRewards ?? []).filter((r) => r && r.id && !have.has(r.id));
  if (fresh.length) { profile.rewards = [...(profile.rewards ?? []), ...fresh]; changedAny = true; }
  if (changedAny) saveProfile();
  return changedAny;
}

/** Fetch the player's admin grants and add any new ones. Safe to call often. */
export async function checkGrants(): Promise<void> {
  if (!client || !account.user) return;
  const { data, error } = await client.from('profiles').select('granted_coins,granted_rewards').eq('id', account.user.id).maybeSingle();
  if (error || !data) return; // columns not added yet: nothing to grant
  if (applyGrants(Number(data.granted_coins ?? 0), data.granted_rewards as Reward[] | null)) changed();
}

/**
 * When the local profile is newer it wins, but coins and rewards granted in the cloud (by the
 * game's admin, or earned on another device) must survive: lifetimeCoins only ever grows, so any
 * extra in the cloud copy is added on top, and cloud rewards not yet collected are kept.
 * The extra already contains any admin grants the other device applied, so grantsApplied moves up
 * with it and applyGrants does not add those coins a second time.
 */
export function mergeCloudGrants(c: Partial<typeof profile>): void {
  const extra = (c.lifetimeCoins ?? 0) - (profile.lifetimeCoins ?? 0);
  if (extra > 0) {
    profile.coins = (profile.coins ?? 0) + extra;
    profile.lifetimeCoins = (profile.lifetimeCoins ?? 0) + extra;
  }
  const grants = Math.max(profile.grantsApplied ?? 0, c.grantsApplied ?? 0);
  const grantsMoved = grants !== (profile.grantsApplied ?? 0);
  if (grantsMoved) profile.grantsApplied = grants;
  const have = new Set([...(profile.rewards ?? []).map((r) => r.id), ...(profile.collectedRewards ?? [])]);
  const fresh = (c.rewards ?? []).filter((r) => r && !have.has(r.id));
  if (fresh.length) profile.rewards = [...(profile.rewards ?? []), ...fresh];
  if (extra > 0 || fresh.length || grantsMoved) saveProfile();
}

/** JSON with object keys sorted, so equal data compares equal whatever order its keys were set in. */
const stableJson = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

const COUNTERS = ['kills', 'deaths', 'aircraftKills', 'tankKills', 'missionsWon', 'missionsPlayed', 'playtimeS'] as const;
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const union = (a: unknown, b: unknown): string[] => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])] as string[])];

/**
 * Field-by-field merge of the local and cloud profiles, so neither copy's progress is lost.
 * Counters only grow, so the larger one is kept; lists are joined. The newer copy's coin balance
 * is kept (it knows about the latest purchases), plus whatever the other copy earned beyond it
 * (its lifetimeCoins surplus).
 */
export function mergeProfileData(local: Partial<Profile>, cloud: Partial<Profile>, cloudNewer: boolean): Profile {
  const out = JSON.parse(JSON.stringify(cloudNewer ? { ...local, ...cloud } : { ...cloud, ...local })) as Profile;
  for (const k of COUNTERS) out[k] = Math.max(count(local[k]), count(cloud[k]));
  out.aircraftFlown = union(local.aircraftFlown, cloud.aircraftFlown);
  out.vehiclesUsed = union(local.vehiclesUsed, cloud.vehiclesUsed);
  const lLife = sanitizeCoins(local.lifetimeCoins);
  const cLife = sanitizeCoins(cloud.lifetimeCoins);
  const winnerCoins = sanitizeCoins(cloudNewer ? cloud.coins : local.coins);
  const surplus = cloudNewer ? Math.max(0, lLife - cLife) : Math.max(0, cLife - lLife);
  out.coins = sanitizeCoins(winnerCoins + surplus);
  out.lifetimeCoins = Math.max(lLife, cLife);
  migrateProfileCoins(out);
  const grants = Math.max(count(local.grantsApplied), count(cloud.grantsApplied));
  if (grants > 0) out.grantsApplied = grants;
  const collected = union(local.collectedRewards, cloud.collectedRewards);
  if (collected.length) out.collectedRewards = collected;
  const rewards = new Map<string, Reward>();
  for (const r of [...(local.rewards ?? []), ...(cloud.rewards ?? [])]) if (r && r.id && !collected.includes(r.id) && !rewards.has(r.id)) rewards.set(r.id, r);
  if (rewards.size || out.rewards) out.rewards = [...rewards.values()];
  return out;
}

/**
 * Two-way sync after login: the newer of local and cloud wins for each kind of save (the profile
 * is merged field by field). If the local saves belong to a different account than the one now
 * signed in, the cloud wins for everything and nothing local is uploaded.
 */
export async function syncNow(): Promise<void> {
  if (!client || !account.user) return;
  const user = account.user;
  window.clearTimeout(pushTimer);
  account.syncing = true;
  changed();
  const { data, error } = await client.from('player_data').select('kind,data,updated_at').eq('user_id', user.id);
  if (account.user?.id !== user.id) {
    // Signed out or switched account meanwhile: the new session runs its own sync.
    account.syncing = false;
    changed();
    return;
  }
  if (error) {
    account.error = `Cloud sync failed: ${error.message}`;
  } else {
    const owner = readOwner();
    const foreign = owner !== '' && owner !== user.id;
    const cloud = new Map((data ?? []).map((r) => [r.kind as Kind, r as { kind: Kind; data: object; updated_at: string }]));
    if (foreign) dirty.clear();
    for (const kind of Object.keys(LOCAL) as Kind[]) {
      const c = cloud.get(kind);
      const localT = stamps[kind] ?? 0;
      const cloudT = c ? Date.parse(c.updated_at) : 0;
      if (foreign) {
        // Another player's progress: take this account's cloud copy, or start fresh (keeping
        // device preferences such as controls and volume).
        if (c) {
          const fresh = defaultSave(kind);
          replaceContents(LOCAL[kind](), { ...fresh, ...c.data });
          stamps[kind] = cloudT;
        } else if (kind !== 'settings') {
          replaceContents(LOCAL[kind](), defaultSave(kind));
          stamps[kind] = 0;
        } else {
          stamps[kind] = 0;
        }
        if (kind === 'profile') {
          migrateProfileCoins(profile);
          if (account.username) profile.callsign = account.username;
        }
        saveQuietly(kind);
      } else if (kind === 'profile' && c) {
        const cloudNewer = cloudT > localT;
        const merged = mergeProfileData(profile, c.data as Partial<Profile>, cloudNewer);
        replaceContents(profile, merged);
        saveQuietly('profile');
        if (stableJson(merged) !== stableJson(mergeProfileData(c.data as Partial<Profile>, c.data as Partial<Profile>, true))) {
          stamps.profile = Math.max(Date.now(), localT, cloudT + 1);
          dirty.add('profile');
        } else {
          stamps.profile = cloudT;
        }
      } else if (c && cloudT > localT) {
        applyingCloud = true;
        try {
          Object.assign(LOCAL[kind](), c.data);
          SAVE[kind]();
        } finally {
          applyingCloud = false;
        }
        stamps[kind] = cloudT;
      } else if (!c || localT > cloudT) {
        dirty.add(kind);
      }
    }
    saveStamps();
    writeOwner(user.id);
    syncedUser = user.id;
    await checkGrants();
    await pushDirty();
    if (!dirty.size) account.error = null;
    account.lastSync = Date.now();
  }
  account.syncing = false;
  changed();
}

async function loadUsername(u: User): Promise<void> {
  if (!client) return;
  const { data } = await client.from('profiles').select('username').eq('id', u.id).maybeSingle();
  account.username = (data?.username as string | undefined) ?? (u.user_metadata?.username as string | undefined) ?? null;
  if (account.username && profile.callsign !== account.username) {
    // The callsign comes from the account; it is not a new local change, so the save is not
    // stamped (stamping it would make the local profile look newer than the cloud copy).
    profile.callsign = account.username;
    saveQuietly('profile');
  }
}

function setSession(s: Session | null): void {
  const was = account.user?.id;
  account.user = s?.user ?? null;
  if (!account.user) {
    account.username = null;
    syncedUser = null;
    window.clearTimeout(pushTimer);
    changed();
    return;
  }
  if (account.user.id !== was) {
    syncedUser = null;
    void loadUsername(account.user).then(() => syncNow());
  }
  changed();
}

/** Restores the session (if any) at start-up. */
export async function initAccount(): Promise<void> {
  if (!client) return;
  const { data } = await client.auth.getSession();
  setSession(data.session);
  client.auth.onAuthStateChange((_e, s) => setSession(s));
}

const USERNAME = /^[A-Za-z0-9_.-]{3,20}$/;

/** Readable message for auth errors (network failures in particular). */
const explain = (m: string): string => (/fetch|network/i.test(m) ? 'Could not reach the account server. Check your connection and try again.' : m);

export async function register(email: string, password: string, username: string): Promise<string | null> {
  if (!client) return 'Online accounts are not configured.';
  if (!USERNAME.test(username)) return 'Username: 3 to 20 letters, digits, dots, dashes or underscores.';
  if (password.length < 8) return 'Password: at least 8 characters.';
  const { data: free, error: checkError } = await client.rpc('username_available', { name: username });
  if (!checkError && free === false) return 'That username is taken.';
  const { error } = await client.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo: location.origin } });
  // The profile insert fails on a duplicate username that slipped past the check.
  if (error && /database error saving new user/i.test(error.message)) return 'That username is taken.';
  return error ? explain(error.message) : null;
}

export async function login(email: string, password: string): Promise<string | null> {
  if (!client) return 'Online accounts are not configured.';
  const { error } = await client.auth.signInWithPassword({ email, password });
  return error ? explain(error.message) : null;
}

/**
 * Signs out after uploading unsynced changes. If the upload fails, the player is not signed out
 * unless `force` is set: the warning returned explains what would stay unsynced. Local saves stay
 * tagged with this account, so they upload the next time it signs in here.
 */
export async function logout(force = false): Promise<string | null> {
  if (!client) return null;
  const ok = await pushDirty();
  if (!ok && !force) {
    const what = [...dirty].map((k) => ({ settings: 'settings', profile: 'profile', custom: 'customisation', campaign: 'campaign progress' })[k]).join(', ');
    return `Your latest changes (${what || 'saves'}) could not be uploaded to the cloud yet. Sign out anyway? They stay in this browser and upload the next time you sign in here.`;
  }
  window.clearTimeout(pushTimer);
  dirty.clear();
  await client.auth.signOut();
  return null;
}

export async function resetPassword(email: string): Promise<string | null> {
  if (!client) return 'Online accounts are not configured.';
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
  return error ? explain(error.message) : null;
}

// ---------------------------------------------------------------------------------------------
// Friends
// ---------------------------------------------------------------------------------------------
export interface Friend {
  id: string;
  username: string;
  status: 'pending-in' | 'pending-out' | 'accepted';
  kills: number;
  missionsWon: number;
}

export async function listFriends(): Promise<Friend[]> {
  if (!client || !account.user) return [];
  const me = account.user.id;
  const { data, error } = await client.from('friendships').select('requester,addressee,status');
  if (error || !data) return [];
  const other = data.map((f) => (f.requester === me ? f.addressee : f.requester) as string);
  if (!other.length) return [];
  const { data: profs } = await client.from('profiles').select('id,username,kills,missions_won').in('id', other);
  const byId = new Map((profs ?? []).map((p) => [p.id as string, p]));
  return data.map((f) => {
    const id = (f.requester === me ? f.addressee : f.requester) as string;
    const p = byId.get(id);
    return {
      id, username: (p?.username as string) ?? '?', kills: (p?.kills as number) ?? 0, missionsWon: (p?.missions_won as number) ?? 0,
      status: f.status === 'accepted' ? 'accepted' : f.requester === me ? 'pending-out' : 'pending-in',
    };
  });
}

export async function addFriend(username: string): Promise<string | null> {
  if (!client || !account.user) return 'Sign in first.';
  const { data: p } = await client.from('profiles').select('id').eq('username', username.trim()).maybeSingle();
  if (!p) return 'No player with that username.';
  if (p.id === account.user.id) return 'That is you.';
  const { error } = await client.from('friendships').insert({ requester: account.user.id, addressee: p.id });
  return error ? (error.code === '23505' ? 'Request already sent.' : error.message) : null;
}

export async function acceptFriend(id: string): Promise<void> {
  if (!client || !account.user) return;
  await client.from('friendships').update({ status: 'accepted' }).eq('requester', id).eq('addressee', account.user.id);
}

export async function removeFriend(id: string): Promise<void> {
  if (!client || !account.user) return;
  const me = account.user.id;
  await client.from('friendships').delete().or(`and(requester.eq.${me},addressee.eq.${id}),and(requester.eq.${id},addressee.eq.${me})`);
}
