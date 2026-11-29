// pointerIntent (battle-retention-280): an intent signal the page cannot raise by itself. A Battle control's intent warms
// the battle's world, the heaviest build the Garage starts (blackglass rose 1.5 GB of heap), so only the player's own act
// counts:
//  - a pointer that moves over the control: a pointermove at a position other than the last one the page saw. A screen
//    that appears under a parked cursor gets a pointerenter and no move (Chrome's hover update). 279's photo gauntlet left
//    the cursor on its Exit, the Garage's Battle came up under it, and the return built a random map's world at once;
//  - focus that a Tab press moved. A restore-focus path (a modal's trigger, a notice's way back, a picker's opener) hands
//    focus back to the control the player last pressed, with no act behind that focusin;
//  - a touch on the control: the page cannot start one.

/** The fields the rule reads, so the selftest drives it with plain objects. */
export interface ActIntentEvent {
  readonly type: string;
  readonly target: unknown;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly movementX?: number;
  readonly movementY?: number;
  readonly key?: string;
}

export interface ActIntentOptions {
  readonly within: (target: unknown) => boolean;
  readonly signal: (event: ActIntentEvent) => void;
  /** After the current task. A Tab moves the focus in its keydown's default action, before the next task runs. */
  readonly afterTask?: (run: () => void) => void;
}

export function createActIntent({ within, signal, afterTask = (run) => { setTimeout(run, 0); } }: ActIntentOptions) {
  let at: { x: number; y: number } | null = null;
  let tabbing = false;
  return {
    /** Document capture, for pointermove, pointerdown and pointerup: each one is where the pointer now is. */
    pointer(event: ActIntentEvent): void {
      const x = event.clientX ?? 0, y = event.clientY ?? 0;
      const moved = at ? x !== at.x || y !== at.y : (event.movementX ?? 0) !== 0 || (event.movementY ?? 0) !== 0;
      at = { x, y };
      if (event.type === 'pointermove' && moved && within(event.target)) signal(event);
    },
    /** Document capture. */
    keydown(event: ActIntentEvent): void {
      if (event.key !== 'Tab' || tabbing) return;
      tabbing = true;
      afterTask(() => { tabbing = false; });
    },
    focusin(event: ActIntentEvent): void {
      if (tabbing && within(event.target)) signal(event);
    },
    touchstart(event: ActIntentEvent): void {
      if (within(event.target)) signal(event);
    },
  };
}

type Listens = Pick<EventTarget, 'addEventListener'>;
// the rule reads its events through ActIntentEvent's fields
const listener = (handler: (event: ActIntentEvent) => void): EventListener => handler as unknown as EventListener;

/** Bind `signal` to the player's own acts on `controls` (pointer moves and Tab presses are read on `doc`). */
export function bindActIntent(doc: Listens, controls: readonly (Listens & Pick<Node, 'contains'>)[], signal: (event: Event) => void): void {
  const within = (target: unknown): boolean => target != null && controls.some((control) => control.contains(target as Node));
  const intent = createActIntent({ within, signal: signal as unknown as (event: ActIntentEvent) => void });
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) doc.addEventListener(type, listener(intent.pointer), { capture: true, passive: true });
  // typing-keys: notes a Tab only: the focus it moves (out of a field too) is the player's act; acts on no key
  doc.addEventListener('keydown', listener(intent.keydown), { capture: true });
  for (const control of controls) {
    control.addEventListener('focusin', listener(intent.focusin));
    control.addEventListener('touchstart', listener(intent.touchstart), { passive: true });
  }
}
