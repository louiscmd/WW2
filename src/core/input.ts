// Keyboard + mouse input with pointer lock. Edge-triggered "pressed" state is cleared every frame.

export class Input {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly released = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  mouseButtons = 0;
  private readonly target: HTMLElement;
  /** When false, game input is ignored (menus open). */
  enabled = false;

  constructor(target: HTMLElement) {
    this.target = target;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (this.enabled && ['Space', 'Tab', 'KeyF', 'ControlLeft'].includes(e.code)) e.preventDefault();
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseButtons = 0;
    });
    target.addEventListener('mousedown', (e) => {
      this.mouseButtons |= 1 << e.button;
      this.pressed.add(`Mouse${e.button}`);
      this.down.add(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => {
      this.mouseButtons &= ~(1 << e.button);
      this.down.delete(`Mouse${e.button}`);
      this.released.add(`Mouse${e.button}`);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    window.addEventListener('wheel', (e) => {
      if (this.locked) this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get locked(): boolean {
    return document.pointerLockElement === this.target;
  }

  lock(): void {
    if (!this.locked) {
      const p = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    }
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock();
  }

  isDown(code: string): boolean {
    return this.enabled && this.down.has(code);
  }

  wasPressed(code: string): boolean {
    return this.enabled && this.pressed.has(code);
  }

  wasReleased(code: string): boolean {
    return this.enabled && this.released.has(code);
  }

  /** Raw pressed check regardless of `enabled` (for Escape / menu toggles). */
  rawPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  /** Marks a press as handled so nothing else reacts to it this frame. */
  consume(code: string): void {
    this.pressed.delete(code);
  }

  axis(neg: string, pos: string): number {
    return (this.isDown(pos) ? 1 : 0) - (this.isDown(neg) ? 1 : 0);
  }

  endFrame(): void {
    this.pressed.clear();
    this.released.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }

  /** Test hook: simulate key state (used by the automated smoke test). */
  simulate(code: string, isDown: boolean): void {
    if (isDown) {
      if (!this.down.has(code)) this.pressed.add(code);
      this.down.add(code);
    } else {
      this.down.delete(code);
      this.released.add(code);
    }
  }
}
