import type { MemoryMappedDevice } from "../memory/memory-device";
import { InterruptSource, type DmgInterruptFlags } from "../memory/interrupt-flags";

export const JOYP_ADDRESS = 0xff00;

export type JoypadButton =
  | "right" | "left" | "up" | "down"
  | "a" | "b" | "select" | "start";

const BUTTON_BITS: Record<JoypadButton, number> = {
  right: 0, left: 1, up: 2, down: 3,
  a: 0, b: 1, select: 2, start: 3,
};

/** DMG P1 joypad matrix with active-low button lines and edge-triggered IRQ. */
export class DmgJoypad implements MemoryMappedDevice {
  private select = 0x30;
  private pressed = new Set<JoypadButton>();

  constructor(private readonly interrupts: Pick<DmgInterruptFlags, "request">) {}

  read8(address: number): number {
    this.assertAddress(address);
    return 0xc0 | this.select | this.readLines();
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
    const before = this.readLines();
    this.select = value & 0x30;
    this.requestOnFallingEdge(before, this.readLines());
  }

  setButton(button: JoypadButton, isPressed: boolean): void {
    if (!(button in BUTTON_BITS)) throw new RangeError(`Unknown joypad button: ${button}.`);
    const before = this.readLines();
    if (isPressed) this.pressed.add(button);
    else this.pressed.delete(button);
    this.requestOnFallingEdge(before, this.readLines());
  }

  releaseAll(): void {
    const before = this.readLines();
    this.pressed.clear();
    this.requestOnFallingEdge(before, this.readLines());
  }

  isPressed(button: JoypadButton): boolean { return this.pressed.has(button); }

  private readLines(): number {
    let lines = 0x0f;
    // P14 low selects directions; P15 low selects action buttons.
    if ((this.select & 0x10) === 0) {
      for (const button of ["right", "left", "up", "down"] as const) {
        if (this.pressed.has(button)) lines &= ~(1 << BUTTON_BITS[button]);
      }
    }
    if ((this.select & 0x20) === 0) {
      for (const button of ["a", "b", "select", "start"] as const) {
        if (this.pressed.has(button)) lines &= ~(1 << BUTTON_BITS[button]);
      }
    }
    return lines;
  }

  private requestOnFallingEdge(before: number, after: number): void {
    if ((before & ~after & 0x0f) !== 0) this.interrupts.request(InterruptSource.Joypad);
  }

  private assertAddress(address: number): void {
    if (address !== JOYP_ADDRESS) throw new RangeError(`Invalid JOYP address: 0x${address.toString(16)}.`);
  }
  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("JOYP value must be a byte.");
  }
}
