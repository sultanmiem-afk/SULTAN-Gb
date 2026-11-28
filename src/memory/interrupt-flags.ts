import type { MemoryMappedDevice } from "./memory-device";

/** DMG interrupt sources, represented by their IF/IE bit positions. */
export enum InterruptSource {
  VBlank = 0,
  LcdStat = 1,
  Timer = 2,
  Serial = 3,
  Joypad = 4,
}

export const INTERRUPT_FLAGS_ADDRESS = 0xff0f;
export const INTERRUPT_REGISTER_UNUSED_BITS = 0xe0;
const INTERRUPT_MASK = 0x1f;

/**
 * Interrupt Flag (IF) register.
 * Bits 0-4 hold interrupt requests; bits 5-7 read as one on DMG.
 */
export class DmgInterruptFlags implements MemoryMappedDevice {
  private flags = 0;

  read8(address: number): number {
    this.assertAddress(address);
    return INTERRUPT_REGISTER_UNUSED_BITS | this.flags;
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
    this.flags = value & INTERRUPT_MASK;
  }

  request(source: InterruptSource): void {
    this.assertSource(source);
    this.flags |= 1 << source;
  }

  clear(source: InterruptSource): void {
    this.assertSource(source);
    this.flags &= ~(1 << source);
  }

  isRequested(source: InterruptSource): boolean {
    this.assertSource(source);
    return (this.flags & (1 << source)) !== 0;
  }

  getPendingMask(): number {
    return this.flags;
  }

  private assertAddress(address: number): void {
    if (address !== INTERRUPT_FLAGS_ADDRESS) {
      throw new RangeError(
        `Invalid IF address: 0x${address.toString(16)}. Expected 0xFF0F.`,
      );
    }
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid IF value: ${value}. Expected an integer from 0x00 to 0xFF.`,
      );
    }
  }

  private assertSource(source: InterruptSource): void {
    if (
      !Number.isInteger(source) ||
      source < InterruptSource.VBlank ||
      source > InterruptSource.Joypad
    ) {
      throw new RangeError(`Invalid interrupt source: ${source}.`);
    }
  }
}
