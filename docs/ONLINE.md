# Online accounts (Supabase)

The game uses Supabase for accounts, cloud saves and friends. Without configuration it runs fully
offline and the Player Profile screen says that online accounts are not set up.

## Setup

1. Create a project at supabase.com.
2. SQL Editor > New query: paste `supabase/schema.sql` and run it. It creates `profiles`,
   `player_data` (cloud saves), `friendships`, `parties` and `party_members`, all with row-level
   security, plus a trigger that creates the profile from the username given at sign-up.
3. Authentication > URL Configuration: set the Site URL to the deployed game
   (`https://ww2-poland-1939.vercel.app`) and add `http://localhost:5173` to the redirect URLs.
4. Project Settings > API: copy the Project URL and the anon (publishable) key. Do not use the
   service-role key anywhere in the game.
5. Local development: copy `.env.example` to `.env.local` and fill in both values.
6. Vercel: Project > Settings > Environment Variables: add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`, then redeploy (Vite reads them at build time).

## What is synced

Settings (including key bindings), profile and statistics, customisation and story-mode progress.
After sign-in the newer copy of each (local or cloud) wins; later changes upload a few seconds
after they happen. Statistics are reported by the game client, so they are not cheat-proof.
