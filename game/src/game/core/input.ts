// One action map (core/bindings.ts), fed by keyboard + mouse and by a controller (core/gamepad.ts), read once per sim
// step into an Intent. The bot writes the same Intent.
// Keyboard: physical keys (KeyboardEvent.code). A keyboard-only mode for trackpads (DESIGN 4): "Aim with keys" (T)
// toggles it, and then aim auto-faces the nearest enemy. A still mouse keeps its aim, as in Duckov (Moo 2026-11-15).
// Controller: twin-stick. The left stick moves (analog: a small tilt walks slowly), the right stick aims
// (actors/stickaim.ts turns it into the aim point), the triggers aim and fire. Sprint latches on a stick click until
// you stop. The last device used picks the glyphs (keycaps, Xbox or PlayStation).
import { binding, glyphs, setDevice } from "./bindings";
import { PadReader, buttonIndex, type Stick } from "./gamepad";
import { prefs } from "./prefs";

export type Intent = {
  move: { x: number; z: number }; // camera-relative stick, |v| <= 1
  /** the frame move is in: unset = the camera's; 0 = world space (a co-op guest's quantized command, core/net) */
  frameYaw?: number;
  aimNdc: { x: number; y: number } | null; // mouse (or the stick's aim point) in NDC, null in keyboard mode
  /** the right stick after its dead zone (screen axes, y down), when the controller is the device in use */
  aimStick: Stick | null;
  fire: boolean;
  firePressed: boolean;
  ads: boolean;
  sprint: boolean;
  melee: boolean;
  roll: boolean;
  interact: boolean;
  interactHeld: boolean;
  map: boolean;
  inv: boolean;
  mini: boolean;
  reload: boolean;
  heal: boolean;
  swap1: boolean;
  swap2: boolean;
  /** mouse wheel steps (or Switch gun presses) this frame: +1 = next gun (combat/arsenal.ts cycleGun) */
  wheel: number;
  /** a quick slot pressed this step (0-5 = slots 3-8), else -1 */
  quick: number;
  /** cancel the timed action (reload, heal, putting gear on) */
  cancel: boolean;
  /** the vault's job log from the pad when bound (the keyboard's J is a keydown listener in home/bunker.ts) */
  jobs?: boolean;
  /** the vault's build mode from the pad (the keyboard's B is a keydown listener in home/bunker.ts) */
  build?: boolean;
};
/** menu navigation from the controller, edges with key-repeat (every menu screen: ui/menunav.ts, ui/settings.ts) */
export type PadNav = {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  confirm: boolean;
  back: boolean;
  menu: boolean;
  /** the bumpers: the previous and next tab */
  prevTab: boolean;
  nextTab: boolean;
  /** Y: a screen's second action (the loot screen's Take all, the pack's Sort) */
  alt: boolean;
  /** X: pick an item up to move it (the loot screen) */
  move: boolean;
  /** LT and RT: an item's second action and Drop (the loot screen) */
  second: boolean;
  drop: boolean;
};

const QUICK = ["q3", "q4", "q5", "q6", "q7", "q8"];
const NAV_DELAY = 0.35,
  NAV_REPEAT = 0.12;
/** pixels of mouse travel in one move that count as "the player picked up the mouse" */
const MOUSE_WAKE = 6;

export class Input {
  /** held keyboard codes and mouse buttons ("Mouse0".."Mouse4") */
  down = new Set<string>();
  pressed = new Set<string>();
  mouse = { x: 0, y: 0, down: false, rdown: false, clicked: false, rclicked: false, movedAt: -9 };
  kbMode = false;
  pad = new PadReader();
  nav: PadNav = {
    up: false,
    down: false,
    left: false,
    right: false,
    confirm: false,
    back: false,
    menu: false,
    prevTab: false,
    nextTab: false,
    alt: false,
    move: false,
    second: false,
    drop: false,
  };
  /** while set (Settings > Controls is listening), the next key, mouse button or pad button goes here, not the game.
   *  Return false to let the event through (a click on another key button picks that key instead). Esc is never
   *  captured: the panel uses it to cancel */
  capture: ((code: string, target: EventTarget | null) => boolean) | null = null;
  private t = 0;
  private wheelAcc = 0;
  private wheelT = 0;
  private sprintLatch = false;
  private navDir = "";
  private navT = 0;
  private stick: Stick = { x: 0, y: 0, m: 0 };

  constructor(el: HTMLElement) {
    addEventListener("keydown", (e) => this.key(e, true), true);
    addEventListener("keyup", (e) => this.key(e, false), true);
    const release = () => {
      this.down.clear();
      this.pressed.clear();
      this.mouse.down = this.mouse.rdown = false;
      this.mouse.clicked = this.mouse.rclicked = false;
      this.wheelAcc = 0;
    };
    addEventListener("blur", release);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) release();
    });
    el.addEventListener("mousemove", (e) => {
      this.mouse.x = (e.clientX / innerWidth) * 2 - 1;
      this.mouse.y = -(e.clientY / innerHeight) * 2 + 1;
      this.mouse.movedAt = this.t;
      const moved = Math.abs(e.movementX) + Math.abs(e.movementY) > MOUSE_WAKE;
      if (moved) {
        if (this.kbMode) this.kbMode = false;
        setDevice("kbm");
      }
    });
    el.addEventListener("mousedown", (e) => this.button(e, true));
    addEventListener(
      "mousedown",
      (e) => {
        if (this.capture && e.target !== el) this.button(e, true);
      },
      true,
    );
    addEventListener("mouseup", (e) => this.button(e, false));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    // the wheel cycles guns (Duckov's ScrollWheelBehaviour "Weapon" option): one step per notch, a trackpad's stream
    // of small deltas adds up to a step, and steps are at least 0.12 s apart so a fling doesn't spin through both guns
    el.addEventListener(
      "wheel",
      (e) => {
        this.wheelAcc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      },
      { passive: true },
    );
  }
  private key(e: KeyboardEvent, isDown: boolean) {
    const t = e.target instanceof HTMLElement ? e.target : null;
    const typing = !!t && (t.isContentEditable || !!t.closest("input, textarea, select"));
    // a key released in a text box must still let go: kept in `down`, a W held into the box walked on forever
    if (typing && isDown) return;
    if (isDown && this.capture && e.code !== "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.capture(e.code, e.target);
      return;
    }
    if (!isDown) {
      this.down.delete(e.code);
      return;
    }
    // IME composition must not become a queued game action.
    if (e.isComposing) return;
    setDevice("kbm");
    // Tab and Space belong to the game, except in the pause screen, where they move the focus and press a button; a
    // key that presses a pause button is the pause screen's only, never the game's too (Space pressed Resume and then
    // dodged as the raid came back: the keyboard contract, rule 5)
    const inPause = !!(e.target as Element | null)?.closest?.(".pause6");
    if (inPause) return;
    if (!this.down.has(e.code)) this.pressed.add(e.code);
    this.down.add(e.code);
    if (e.code === "Tab" || e.code === "Space") e.preventDefault();
  }
  private button(e: MouseEvent, isDown: boolean) {
    const code = "Mouse" + e.button;
    if (isDown && this.capture && this.capture(code, e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.button === 0) this.mouse.down = isDown;
    if (e.button === 2) this.mouse.rdown = isDown;
    if (!isDown) {
      this.down.delete(code);
      return;
    }
    if (e.button === 0) this.mouse.clicked = true;
    if (e.button === 2) this.mouse.rclicked = true;
    setDevice("kbm");
    this.pressed.add(code);
    this.down.add(code);
  }
  /** A screen on top of the game (home/econ-ui.ts's result overlays) acted on this key itself, so the game must not
   *  read the same press on its next step: one press does one thing. Its own keydown listener can't stop this one,
   *  which is on the same target and runs first. The key stays held until it is released. */
  consume(code: string) {
    this.pressed.delete(code);
  }
  /** the mouse aims unless keyboard mode is on (T) or the controller is in use */
  get usingMouse() {
    return !this.kbMode && glyphs.device === "kbm";
  }
  /** is the action held on the keyboard/mouse or the pad */
  held(id: string) {
    const b = binding(id);
    return (!!b.key && this.down.has(b.key)) || (!!b.alt && this.down.has(b.alt)) || this.pad.held(buttonIndex(b.pad));
  }
  /** was the action pressed since the last read */
  hit(id: string) {
    const b = binding(id);
    return this.keyHit(b) || this.pad.hit(buttonIndex(b.pad));
  }
  private keyHit(b: ReturnType<typeof binding>) {
    const p = this.pressed;
    return (!!b.key && p.has(b.key)) || (!!b.alt && p.has(b.alt));
  }
  read(dt: number, vault = false): Intent {
    this.t += dt;
    const st = prefs.stick;
    this.pad.poll(st.deadL, st.deadR);
    if (this.pad.active) setDevice("pad", this.pad.kind);
    // a connected pad picks the glyph family (Xbox or PlayStation) before it is ever pressed
    else if (this.pad.connected && glyphs.pad !== this.pad.kind) setDevice(glyphs.device, this.pad.kind);
    if (this.capture) {
      this.capturePad();
      return this.idle();
    }
    if (this.hit("kbaim")) this.kbMode = !this.kbMode;
    const usingPad = glyphs.device === "pad";
    let x = (this.held("right") ? 1 : 0) - (this.held("left") ? 1 : 0);
    let z = (this.held("down") ? 1 : 0) - (this.held("up") ? 1 : 0);
    const l = Math.hypot(x, z) || 1;
    x /= l;
    z /= l;
    const ls = this.pad.left;
    if (ls.m > 0) {
      x = ls.x;
      z = ls.y;
    }
    // sprint on a stick click latches until you stop (holding a stick down while steering is tiring)
    if (this.hit("sprint") && ls.m > 0) this.sprintLatch = true;
    if (ls.m < 0.25) this.sprintLatch = false;
    let quick = -1;
    for (let k = 0; k < QUICK.length; k++) if (this.hit(QUICK[k])) quick = k;
    const i: Intent = {
      move: { x, z },
      aimNdc: this.usingMouse ? { x: this.mouse.x, y: this.mouse.y } : null,
      aimStick: usingPad ? this.stick : null,
      fire: this.held("fire"),
      firePressed: this.hit("fire"),
      ads: this.held("aim"),
      sprint: this.held("sprint") || this.sprintLatch,
      melee: this.hit("melee"),
      roll: this.hit("dash"),
      interact: this.hit("use"),
      interactHeld: this.held("use"),
      reload: this.hit("reload"),
      heal: this.hit("heal"),
      map: this.hit("map"),
      inv: vault ? this.keyHit(binding("pack")) : this.hit("pack"),
      mini: this.hit("mini"),
      swap1: this.hit("gun1"),
      swap2: this.hit("gun2"),
      wheel: this.hit("swap") ? 1 : 0,
      quick,
      cancel: this.hit("cancel"),
      jobs: vault && this.pad.hit(buttonIndex(binding("jobs").pad)),
      build: this.pad.hit(buttonIndex(binding("build").pad)),
    };
    if (usingPad) {
      const r = this.pad.right;
      this.stick.x = r.x;
      this.stick.y = r.y;
      this.stick.m = r.m;
    }
    if (Math.abs(this.wheelAcc) >= 50 && this.t - this.wheelT > 0.12) {
      i.wheel = Math.sign(this.wheelAcc);
      this.wheelAcc = 0;
      this.wheelT = this.t;
    } else if (this.t - this.wheelT > 0.4) this.wheelAcc *= 0.5;
    this.readNav(dt);
    this.pressed.clear();
    this.mouse.clicked = this.mouse.rclicked = false;
    return i;
  }
  private capturePad() {
    for (let b = 0; b < this.pad.down.length; b++) {
      if (!this.pad.hit(b)) continue;
      this.capture?.("b" + b, null);
      return;
    }
  }
  /** the dpad or the left stick as one-step menu moves with repeat; A confirms, B backs out, Start is the menu */
  private readNav(dt: number) {
    const p = this.pad,
      n = this.nav,
      ls = p.left;
    const dir =
      p.held(12) || ls.y < -0.6
        ? "up"
        : p.held(13) || ls.y > 0.6
          ? "down"
          : p.held(14) || ls.x < -0.6
            ? "left"
            : p.held(15) || ls.x > 0.6
              ? "right"
              : "";
    n.up = n.down = n.left = n.right = false;
    if (dir && dir !== this.navDir) {
      this.navT = NAV_DELAY;
      n[dir as "up"] = true;
    } else if (dir) {
      this.navT -= dt;
      if (this.navT <= 0) {
        this.navT = NAV_REPEAT;
        n[dir as "up"] = true;
      }
    }
    this.navDir = dir;
    n.confirm = p.hit(0);
    n.back = p.hit(1);
    n.menu = p.hit(9);
    n.prevTab = p.hit(4);
    n.nextTab = p.hit(5);
    n.alt = p.hit(3);
    n.move = p.hit(2);
    n.second = p.hit(6);
    n.drop = p.hit(7);
  }
  private idle(): Intent {
    this.pressed.clear();
    this.mouse.clicked = this.mouse.rclicked = false;
    return {
      move: { x: 0, z: 0 },
      aimNdc: null,
      aimStick: null,
      fire: false,
      firePressed: false,
      ads: false,
      sprint: false,
      melee: false,
      roll: false,
      interact: false,
      interactHeld: false,
      map: false,
      inv: false,
      mini: false,
      reload: false,
      heal: false,
      swap1: false,
      swap2: false,
      wheel: 0,
      quick: -1,
      cancel: false,
    };
  }
}
