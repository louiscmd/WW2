-- World War II: Poland 1939 — Supabase schema.
-- Run once in the Supabase SQL editor (Project > SQL Editor > New query > paste > Run).
-- Every table has row-level security: a player can only read and write their own data; public
-- profile fields (username, stats) are readable by signed-in players for friend search.

-- ---------------------------------------------------------------------------------------------
-- Profiles: one row per account, created automatically on sign-up.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 20 and username ~ '^[A-Za-z0-9_.-]+$'),
  created_at timestamptz not null default now(),
  -- Public statistics (copied from the player's synced profile).
  kills integer not null default 0,
  deaths integer not null default 0,
  aircraft_kills integer not null default 0,
  tank_kills integer not null default 0,
  missions_won integer not null default 0,
  missions_played integer not null default 0,
  campaign_progress integer not null default 0,
  updated_at timestamptz not null default now()
);

-- Coins (added 2026-12-12; additive migration, safe to re-run on an existing database).
alter table public.profiles add column if not exists coins int not null default 0, add column if not exists lifetime_coins int not null default 0;

alter table public.profiles enable row level security;

drop policy if exists "profiles readable by signed-in players" on public.profiles;
create policy "profiles readable by signed-in players" on public.profiles
  for select to authenticated using (true);

drop policy if exists "players update their own profile" on public.profiles;
create policy "players update their own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Create the profile from the username given at sign-up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username', 'player_' || substr(new.id::text, 1, 8)));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Sign-up form: is a username free? (Profiles are not readable before signing in.)
create or replace function public.username_available(name text) returns boolean
language sql security definer stable set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(name));
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Cloud saves: settings, profile, customisation and campaign progress as JSON documents.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.player_data (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('settings', 'profile', 'custom', 'campaign')),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

alter table public.player_data enable row level security;

drop policy if exists "players read their own data" on public.player_data;
create policy "players read their own data" on public.player_data
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "players insert their own data" on public.player_data;
create policy "players insert their own data" on public.player_data
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "players update their own data" on public.player_data;
create policy "players update their own data" on public.player_data
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "players delete their own data" on public.player_data;
create policy "players delete their own data" on public.player_data
  for delete to authenticated using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------------------------
-- Friends (requests and accepted friendships). Prepared for multiplayer parties.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.friendships (
  requester uuid not null references auth.users (id) on delete cascade,
  addressee uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

alter table public.friendships enable row level security;

drop policy if exists "both sides see the friendship" on public.friendships;
create policy "both sides see the friendship" on public.friendships
  for select to authenticated using (auth.uid() = requester or auth.uid() = addressee);

drop policy if exists "players send requests as themselves" on public.friendships;
create policy "players send requests as themselves" on public.friendships
  for insert to authenticated with check (auth.uid() = requester and status = 'pending');

drop policy if exists "the addressee accepts" on public.friendships;
create policy "the addressee accepts" on public.friendships
  for update to authenticated using (auth.uid() = addressee) with check (auth.uid() = addressee);

drop policy if exists "either side removes" on public.friendships;
create policy "either side removes" on public.friendships
  for delete to authenticated using (auth.uid() = requester or auth.uid() = addressee);

-- ---------------------------------------------------------------------------------------------
-- Parties (preparation for multiplayer; not used by the game yet).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  leader uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.party_members (
  party_id uuid not null references public.parties (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (party_id, user_id)
);

alter table public.parties enable row level security;
alter table public.party_members enable row level security;

-- Membership check that bypasses row-level security, so policies do not recurse into themselves.
create or replace function public.is_party_member(p uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.party_members where party_id = p and user_id = auth.uid());
$$;

drop policy if exists "members and leader see the party" on public.parties;
create policy "members and leader see the party" on public.parties
  for select to authenticated using (
    auth.uid() = leader or public.is_party_member(id)
  );

drop policy if exists "players create parties they lead" on public.parties;
create policy "players create parties they lead" on public.parties
  for insert to authenticated with check (auth.uid() = leader);

drop policy if exists "leader disbands" on public.parties;
create policy "leader disbands" on public.parties
  for delete to authenticated using (auth.uid() = leader);

drop policy if exists "members see each other" on public.party_members;
create policy "members see each other" on public.party_members
  for select to authenticated using (
    user_id = auth.uid() or public.is_party_member(party_id)
  );

drop policy if exists "players join as themselves" on public.party_members;
create policy "players join as themselves" on public.party_members
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "players leave" on public.party_members;
create policy "players leave" on public.party_members
  for delete to authenticated using (user_id = auth.uid());

-- Admin grants (coins and reward pop-ups). The game only reads these; it never writes them,
-- so a player's save can't overwrite a grant. Add to granted_coins and append to granted_rewards.
alter table public.profiles add column if not exists granted_coins int not null default 0,
  add column if not exists granted_rewards jsonb not null default '[]'::jsonb;
