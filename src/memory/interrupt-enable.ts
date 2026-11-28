import type { MemoryMappedDevice } from "./memory-device";
import { INTERRUPT_REGISTER_UNUSED_BITS, InterruptSource } from "./interrupt-flags";

/** DMG Interrupt Enable (IE) register at FFFF. */
export const INTERRUPT_ENABLE_ADDRESS = 0xffff;
const INTERRUPT_MASK = 0x1f;

export class DmgInterruptEnable implements MemoryMappedDevice {
  private enabled = 0;

  read8(address: number): number {
    this.assertAddress(address);
    return INTERRUPT_REGISTER_UNUSED_BITS | this.enabled;
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
    this.enabled = value & INTERRUPT_MASK;
  }

  enable(source: InterruptSource): void {
    this.assertSource(source);
    this.enabled |= 1 << source;
  }

  disable(source: InterruptSource): void {
    this.assertSource(source);
    this.enabled &= ~(1 << source);
  }

  isEnabled(source: InterruptSource): boolean {
    this.assertSource(source);
    return (this.enabled & (1 << source)) !== 0;
  }

  getEnabledMask(): number {
    return this.enabled;
  }

  private assertAddress(address: number): void {
    if (address !== INTERRUPT_ENABLE_ADDRESS) {
      throw new RangeError(
        `Invalid IE address: 0x${address.toString(16)}. Expected 0xFFFF.`,
      );
    }
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid IE value: ${value}. Expected an integer from 0x00 to 0xFF.`,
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
