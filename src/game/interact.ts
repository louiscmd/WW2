// Reusable "press F" interaction system. Anything the player can use (supply crates, vehicles,
// wounded comrades, doors later) offers an InteractOption; each frame the player controller
// collects the options nearby and pickInteraction chooses the one being looked at. Only that one
// is shown as a prompt and only that one runs when the key is pressed, so two prompts never fight.
import { Vector3 } from 'three';

export interface InteractOption {
  /** Prompt text after "PRESS F – ", e.g. "OPEN WEAPON CRATE". */
  label: string;
  /** Point the player has to look toward (centre of the object). */
  pos: Vector3;
  /** Maximum horizontal distance from the player, metres. */
  range: number;
  /** Unusable options still show, greyed, with the reason ("Enemy crate", "Vehicle moving"). */
  enabled: boolean;
  reason?: string;
  /** Which binding triggers it (default: interact). */
  action?: 'interact' | 'heal';
  /** Higher wins when two options are equally well aimed at (e.g. seat over repair). */
  priority?: number;
  run(): void;
}

/**
 * Chooses the option the player is facing: within range, inside a 60 degree cone (or right next to
 * the player), scored by distance and how directly it is looked at.
 */
export function pickInteraction(feet: Vector3, look: Vector3, options: readonly InteractOption[]): InteractOption | null {
  const lx = look.x, lz = look.z;
  const ll = Math.hypot(lx, lz) || 1;
  let best: InteractOption | null = null;
  let bestScore = Infinity;
  for (const o of options) {
    const dx = o.pos.x - feet.x, dz = o.pos.z - feet.z;
    const d = Math.hypot(dx, dz);
    if (d > o.range) continue;
    const cos = d > 0.05 ? (dx * lx + dz * lz) / (d * ll) : 1;
    if (d > 1.3 && cos < 0.5) continue;
    const score = (d + 0.5) * (2.2 - cos) - (o.priority ?? 0) * 0.5;
    if (score < bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}
