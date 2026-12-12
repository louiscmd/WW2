// Landing craft: the LCVP ("Higgins boat") of the Omaha landings. Pure simulation (no rendering): the craft's
// figures, the places in its well, the phases of a run in (loading offshore, under way, grounded, ramp down,
// unloading, backing off) and the ramp's timing, and the rules of the boat waves (how many boats at once).
// The entity is src/entities/boat.ts, the waves src/game/landing.ts, the model tools/blender/boats.py.

/** Figures of the LCVP (Higgins Industries, 1942-45). Local frame of the boat as in the game: bow toward -Z, right +X,
 *  up +Y, origin on the keel at mid-length (keel bottom at y = 0). Matches tools/blender/boats.py. */
export const LCVP = {
  id: 'lcvp',
  name: 'LCVP (Higgins boat)',
  length: 11.05,
  beam: 3.3,
  /** Keel to the top of the ramp's bar rail. */
  height: 3.15,
  /** Mean draught loaded (m): the keel this far under the water at rest. */
  draft: 0.8,
  /** The bottom under the ramp hinge is this far above the keel (the bow "spoon"): it touches the sand first. */
  bowRise: 0.42,
  /** 9 knots loaded. */
  speed: 4.63,
  /** Astern (backing off the beach). */
  reverseSpeed: 2.2,
  /** Turning rate at speed, rad/s. */
  turnRate: 0.22,
  capacity: 36,
  /** The well floor above the keel; the men stand on it. */
  floorY: 0.42,
  /** Half width of the well and its fore and after ends (local z). */
  wellHalfX: 1.4,
  wellFrontZ: -5.37,
  wellAftZ: 0.85,
  /** Top of the hull sides (the gunwale). */
  sideTop: 1.46,
  /** The ramp hinge (bottom edge of the ramp, local) and the ramp's length from the hinge to its top edge. */
  hinge: [0, 0.44, -5.37] as [number, number, number],
  rampLength: 2.1,
  rampWidth: 3.02,
  /** Where the coxswain stands (feet) in his armoured box on the stern deck. */
  coxswain: [0.92, 1.25, 2.35] as [number, number, number],
  /** Stern deck height (engine room). */
  deckY: 1.25,
  /** Steel plate of the ramp and the sides of the well (mm). */
  plateMm: 6,
  note: 'Plywood hull with a steel ramp and armour plate round the well and the coxswain; 36 men or a jeep and 12; 9 knots.',
} as const;

/** Rows of three from the ramp aft: places for 36 men (feet on the well floor), front row first (the exit order). */
export function lcvpSeats(): [number, number, number][] {
  const out: [number, number, number][] = [];
  const rows = 12, front = LCVP.wellFrontZ + 0.95, back = LCVP.wellAftZ - 0.4;
  for (let r = 0; r < rows; r++) {
    const z = front + ((back - front) * r) / (rows - 1);
    for (const x of [-0.62, 0, 0.62]) out.push([x, LCVP.floorY, z]);
  }
  return out;
}

/** Seconds from grounding to the coxswain dropping the ramp (he waits for the boat to settle). */
export const GROUND_PAUSE_S = 1.2;
/** Seconds the ramp takes to fall open (winch brake released, the ramp swings down on its cable). */
export const RAMP_OPEN_S = 3.2;
/** Seconds to wind the ramp back up while backing off. */
export const RAMP_CLOSE_S = 5;
/** Longest the boat stays on the beach with its ramp down (then it backs off whoever is still aboard). */
export const OPEN_MAX_S = 30;
/** Backing off the beach, then turning away and leaving. */
export const RETRACT_S = 10;
export const LEAVE_S = 35;
/** A destroyed boat sinks and is gone after this. */
export const SINK_S = 40;
/** Default loading wait offshore before a boat sets off without a full load (the player is never stuck). */
export const LOAD_WAIT_S = 15;
/** A boat waiting for a wave (BoatInputs.minLoad) sets off with whoever is aboard after this at the latest. */
export const LOAD_MAX_S = 60;
/** Men a boat of a later wave waits for before it sets off (a boat of one or two men is no wave). */
export const WAVE_MIN = 10;

export type BoatPhase = 'loading' | 'underway' | 'grounded' | 'opening' | 'open' | 'retracting' | 'leaving' | 'gone' | 'sunk';

export interface BoatRun {
  phase: BoatPhase;
  /** Seconds in the current phase. */
  t: number;
  /** Ramp open fraction: 0 closed (vertical), 1 down. */
  ramp: number;
  /** Loading: how long to wait for men before setting off. */
  wait: number;
  /** Seconds of the leaving phase before the boat is gone (default LEAVE_S; longer for a boat going back to a ship). */
  leaveS?: number;
}

export const newBoatRun = (wait = LOAD_WAIT_S): BoatRun => ({ phase: 'loading', t: 0, ramp: 0, wait });

export interface BoatInputs {
  /** Men aboard (in the well, alive). */
  aboard: number;
  capacity: number;
  /** The bow has touched the bottom. */
  grounded: boolean;
  /** Someone at the ramp asked for it to drop (F), honoured once grounded. */
  openNow?: boolean;
  /** Destroyed. */
  destroyed?: boolean;
  /** Men to wait for after the wait (a wave); the boat still goes with anyone aboard after LOAD_MAX_S. Default 1. */
  minLoad?: number;
}

function enter(r: BoatRun, p: BoatPhase): void {
  r.phase = p;
  r.t = 0;
}

/**
 * Advances a run by dt. Loading: the boat sets off full or after its wait with at least one man aboard. Under way to
 * the beach until the bow grounds; a short pause, then the ramp falls (RAMP_OPEN_S); unloading until the well is empty
 * (or OPEN_MAX_S); backing off with the ramp winding up; leaving; gone. A destroyed boat sinks.
 * Returns the phase it entered this step, if any (the entity plays the sounds and moves the men on it).
 */
export function stepBoatRun(r: BoatRun, inp: BoatInputs, dt: number): BoatPhase | null {
  const before = r.phase;
  r.t += dt;
  if (inp.destroyed && r.phase !== 'sunk' && r.phase !== 'gone') enter(r, 'sunk');
  switch (r.phase) {
    case 'loading':
      if (
        inp.aboard >= inp.capacity ||
        (r.t >= r.wait && inp.aboard >= Math.max(1, inp.minLoad ?? 1)) ||
        (r.t >= Math.max(r.wait, LOAD_MAX_S) && inp.aboard > 0)
      )
        enter(r, 'underway');
      break;
    case 'underway':
      if (inp.grounded) enter(r, 'grounded');
      break;
    case 'grounded':
      if (r.t >= GROUND_PAUSE_S || inp.openNow) enter(r, 'opening');
      break;
    case 'opening':
      r.ramp = Math.min(1, r.ramp + dt / RAMP_OPEN_S);
      if (r.ramp >= 1) enter(r, 'open');
      break;
    case 'open':
      if ((inp.aboard === 0 && r.t > 2.5) || r.t > OPEN_MAX_S) enter(r, 'retracting');
      break;
    case 'retracting':
      r.ramp = Math.max(0, r.ramp - dt / RAMP_CLOSE_S);
      if (r.t > RETRACT_S) enter(r, 'leaving');
      break;
    case 'leaving':
      r.ramp = Math.max(0, r.ramp - dt / RAMP_CLOSE_S);
      if (r.t > (r.leaveS ?? LEAVE_S)) enter(r, 'gone');
      break;
    case 'sunk':
      if (r.t > SINK_S) enter(r, 'gone');
      break;
    default:
      break;
  }
  return r.phase !== before ? r.phase : null;
}

/**
 * The ramp's angle (rad from closed) for an open fraction: it swings down slowly at first as the brake lets go, then
 * falls, and stops where its edge meets the sand (`restAngle`, about 80-90 degrees).
 */
export function rampAngle(open: number, restAngle: number): number {
  const k = Math.max(0, Math.min(1, open));
  const e = k * k * (3 - 2 * k) * 0.35 + k * k * 0.65;
  return e * restAngle;
}

/**
 * The angle (from closed) at which the ramp's edge rests on the bottom `drop` m below the hinge: past 90 degrees when
 * the sand is lower than the hinge, short of it when higher. Kept between 70 and 110 degrees.
 */
export function rampRestAngle(drop: number, length: number = LCVP.rampLength): number {
  const s = Math.max(-0.94, Math.min(0.94, drop / length));
  const a = Math.PI / 2 + Math.asin(s);
  return Math.max((70 * Math.PI) / 180, Math.min((110 * Math.PI) / 180, a));
}

/** People may walk out once the ramp is this far down. */
export const RAMP_WALKABLE = 0.85;

// ------------------------------------------------------------------------------------------- the boat waves
/** Boats afloat at once (all lanes), for performance. */
export const BOAT_CAP = 8;

export interface LaneStatus {
  id: string;
  /** A boat of this lane is loading offshore now. */
  loading: boolean;
  /** Seconds since the last boat of this lane set off. */
  sinceLaunch: number;
}

/**
 * Which lanes get a new boat now: those with no boat loading, once their previous boat has had a few seconds' start
 * (`gap`), while fewer than `cap` boats are in the water. Fills lanes in the given order.
 */
export function lanesToLaunch(lanes: LaneStatus[], alive: number, cap = BOAT_CAP, gap = 4): string[] {
  const out: string[] = [];
  let n = alive;
  for (const l of lanes) {
    if (n >= cap) break;
    if (l.loading || l.sinceLaunch < gap) continue;
    out.push(l.id);
    n++;
  }
  return out;
}
