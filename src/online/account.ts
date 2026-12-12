// Online accounts (Supabase): registration, login, password reset, cloud saves synced with the
// local ones, public profile statistics and friends. Configured only through the build-time
// environment variables VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (the public, row-level-
// security-protected key). No service-role key is ever used in the browser.
// Without them, accounts are reported as "not configured" and the game stays fully local.
import { createClient, Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  campaignSave, customization, type Reward, migrateProfileCoins, onSaved, profile, saveCampaign, saveCustomization, saveProfile, saveSettings, settings,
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

const LOCAL: Record<Kind, () => object> = { settings: () => settings, profile: () => profile, custom: () => customization, campaign: () => campaignSave };
const SAVE: Record<Kind, () => void> = { settings: saveSettings, profile: saveProfile, custom: saveCustomization, campaign: saveCampaign };

let applyingCloud = false;
let pushTimer = 0;
const dirty = new Set<Kind>();

onSaved((what) => {
  if (applyingCloud) return;
  stamps[what] = Date.now();
  saveStamps();
  if (!client || !account.user) return;
  dirty.add(what);
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void pushDirty(), 2500);
});

async function pushDirty(): Promise<void> {
  if (!client || !account.user) return;
  const kinds = [...dirty];
  dirty.clear();
  const rows = kinds.map((kind) => ({ user_id: account.user!.id, kind, data: LOCAL[kind](), updated_at: new Date(stamps[kind] ?? Date.now()).toISOString() }));
  if (!rows.length) return;
  const { error } = await client.from('player_data').upsert(rows);
  if (error) account.error = `Cloud save failed: ${error.message}`;
  else {
    account.error = null;
    account.lastSync = Date.now();
    if (kinds.includes('profile') || kinds.includes('campaign')) await pushStats();
  }
  changed();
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
 * When the local profile is newer it wins, but coins and rewards granted in the cloud (by the
 * game's admin, or earned on another device) must survive: lifetimeCoins only ever grows, so any
 * extra in the cloud copy is added on top, and cloud rewards not yet collected are kept.
 */
export function mergeCloudGrants(c: Partial<typeof profile>): void {
  const extra = (c.lifetimeCoins ?? 0) - (profile.lifetimeCoins ?? 0);
  if (extra > 0) {
    profile.coins = (profile.coins ?? 0) + extra;
    profile.lifetimeCoins = (profile.lifetimeCoins ?? 0) + extra;
  }
  const have = new Set([...(profile.rewards ?? []).map((r) => r.id), ...(profile.collectedRewards ?? [])]);
  const fresh = (c.rewards ?? []).filter((r) => r && !have.has(r.id));
  if (fresh.length) profile.rewards = [...(profile.rewards ?? []), ...fresh];
  if (extra > 0 || fresh.length) saveProfile();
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

/** Two-way sync after login: the newer of local and cloud wins for each kind of save. */
export async function syncNow(): Promise<void> {
  if (!client || !account.user) return;
  account.syncing = true;
  changed();
  const { data, error } = await client.from('player_data').select('kind,data,updated_at').eq('user_id', account.user.id);
  if (error) {
    account.error = `Cloud sync failed: ${error.message}`;
  } else {
    const cloud = new Map((data ?? []).map((r) => [r.kind as Kind, r as { kind: Kind; data: object; updated_at: string }]));
    for (const kind of Object.keys(LOCAL) as Kind[]) {
      const c = cloud.get(kind);
      const localT = stamps[kind] ?? 0;
      const cloudT = c ? Date.parse(c.updated_at) : 0;
      if (c && cloudT > localT) {
        applyingCloud = true;
        Object.assign(LOCAL[kind](), c.data);
        if (kind === 'profile') migrateProfileCoins(profile);
        SAVE[kind]();
        applyingCloud = false;
        stamps[kind] = cloudT;
      } else if (!c || localT > cloudT) {
        if (c && kind === 'profile') mergeCloudGrants(c.data as Partial<typeof profile>);
        dirty.add(kind);
      }
    }
    saveStamps();
    await checkGrants();
    await pushDirty();
    account.error = null;
    account.lastSync = Date.now();
  }
  account.syncing = false;
  changed();
}

async function loadUsername(u: User): Promise<void> {
  if (!client) return;
  const { data } = await client.from('profiles').select('username').eq('id', u.id).maybeSingle();
  account.username = (data?.username as string | undefined) ?? (u.user_metadata?.username as string | undefined) ?? null;
  if (account.username) {
    profile.callsign = account.username;
    saveProfile();
  }
}

function setSession(s: Session | null): void {
  const was = account.user?.id;
  account.user = s?.user ?? null;
  if (!account.user) {
    account.username = null;
    changed();
    return;
  }
  if (account.user.id !== was) {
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

export async function logout(): Promise<void> {
  if (!client) return;
  await pushDirty();
  await client.auth.signOut();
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
