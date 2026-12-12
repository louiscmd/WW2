// Multiplayer rooms over Supabase Realtime: a room is a broadcast channel named by a five-letter
// code. Presence gives the player list (callsign, side, host); broadcast carries the game traffic.
// The host (who created the room) starts the battle and runs the AI and objectives; see
// game/netSync.ts for what each message contains.
//
// Supabase Free plan limits (2026): 100 messages per second per project and 2 million per month,
// counted per delivery. Each player sends five messages a second to every other player: four
// players make about 80 a second, inside the limit.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Faction } from '../sim/ballistics';
import { client } from './account';

export interface RoomPlayer {
  id: string;
  name: string;
  side: Faction;
  host: boolean;
}

export type RoomMessage = { from: string; t: string; d: unknown };

/** Players per room: keeps the message rate inside the free plan. */
export const MAX_PLAYERS = 4;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = (): string => Array.from({ length: 5 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
const newId = (): string => Math.random().toString(36).slice(2, 10);

export class Room {
  readonly me = newId();
  readonly players = new Map<string, RoomPlayer>();
  private channel: RealtimeChannel | null = null;
  private readonly handlers: ((m: RoomMessage) => void)[] = [];
  private readonly changeHandlers: (() => void)[] = [];
  private self: RoomPlayer;
  /** Messages sent this second (for the HUD and the rate guard). */
  sentThisSecond = 0;
  private secondStart = 0;
  closed = false;

  private constructor(readonly code: string, readonly isHost: boolean, name: string, side: Faction) {
    this.self = { id: this.me, name, side, host: isHost };
  }

  /** Creates a new room as its host. */
  static create(name: string, side: Faction): Promise<Room> {
    return new Room(newCode(), true, name, side).connect();
  }

  /** Joins an existing room by its code. Fails if nobody is in it or it is full. */
  static async join(code: string, name: string, side: Faction): Promise<Room> {
    const r = await new Room(code.trim().toUpperCase(), false, name, side).connect();
    await new Promise((res) => setTimeout(res, 1200)); // let presence arrive
    const others = [...r.players.values()].filter((p) => p.id !== r.me);
    if (!others.some((p) => p.host)) {
      r.leave();
      throw new Error(`No game is running with the code ${code.toUpperCase()}.`);
    }
    if (r.players.size > MAX_PLAYERS) {
      r.leave();
      throw new Error(`That game is full (${MAX_PLAYERS} players).`);
    }
    return r;
  }

  private connect(): Promise<Room> {
    if (!client) return Promise.reject(new Error('Online play is not configured in this build.'));
    const ch = client.channel(`ww2-room-${this.code}`, { config: { broadcast: { self: false, ack: false }, presence: { key: this.me } } });
    this.channel = ch;
    ch.on('broadcast', { event: 'm' }, ({ payload }) => {
      for (const h of this.handlers) h(payload as RoomMessage);
    });
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<RoomPlayer>();
      this.players.clear();
      for (const list of Object.values(state)) for (const p of list) this.players.set(p.id, { id: p.id, name: p.name, side: p.side, host: p.host });
      for (const h of this.changeHandlers) h();
    });
    return new Promise((resolve, reject) => {
      // Once the attempt has failed (or timed out), the channel is removed and a late SUBSCRIBED
      // is ignored, so no unseen player or host is left in the room's presence.
      let settled = false;
      const fail = (err: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.closed = true;
        this.channel = null;
        void client!.removeChannel(ch);
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error('Could not reach the game server (Supabase Realtime). Check your connection.')), 10000);
      ch.subscribe((status) => {
        if (settled) return;
        if (status === 'SUBSCRIBED') {
          void ch.track(this.self).then(() => {
            if (settled) return; // timed out while tracking: fail() already removed the channel
            settled = true;
            clearTimeout(timer);
            resolve(this);
          }, () => fail(new Error('Could not join the game room.')));
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          fail(new Error(`Connection failed (${status}).`));
        }
      });
    });
  }

  get host(): RoomPlayer | undefined {
    return [...this.players.values()].find((p) => p.host);
  }

  get mySide(): Faction {
    return this.self.side;
  }

  get myName(): string {
    return this.self.name;
  }

  setSide(side: Faction): void {
    this.self = { ...this.self, side };
    void this.channel?.track(this.self);
  }

  onMessage(h: (m: RoomMessage) => void): () => void {
    this.handlers.push(h);
    return () => this.handlers.splice(this.handlers.indexOf(h), 1);
  }

  onChange(h: () => void): () => void {
    this.changeHandlers.push(h);
    return () => this.changeHandlers.splice(this.changeHandlers.indexOf(h), 1);
  }

  send(t: string, d: unknown): void {
    if (!this.channel || this.closed) return;
    const now = performance.now();
    if (now - this.secondStart > 1000) {
      this.secondStart = now;
      this.sentThisSecond = 0;
    }
    this.sentThisSecond++;
    void this.channel.send({ type: 'broadcast', event: 'm', payload: { from: this.me, t, d } satisfies RoomMessage });
  }

  leave(): void {
    if (this.closed) return;
    this.closed = true;
    const ch = this.channel;
    this.channel = null;
    if (ch && client) {
      void ch.untrack().finally(() => client!.removeChannel(ch));
    }
    this.handlers.length = 0;
    this.changeHandlers.length = 0;
  }
}
