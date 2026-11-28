import type { MemoryMappedDevice } from "./memory-device";

/** DMG internal Work RAM occupies 8 KiB at C000-DFFF. */
export const WRAM_START = 0xc000;
export const WRAM_END = 0xdfff;
export const WRAM_SIZE = WRAM_END - WRAM_START + 1;

/**
 * 8 KiB of internal DMG work RAM.
 *
 * The device accepts absolute WRAM addresses. Echo RAM is translated by
 * DmgMemoryBus before access, so both address windows use this same storage.
 */
export class DmgWorkRam implements MemoryMappedDevice {
  private readonly bytes = new Uint8Array(WRAM_SIZE);

  read8(address: number): number {
    return this.bytes[this.toOffset(address)];
  }

  write8(address: number, value: number): void {
    const offset = this.toOffset(address);
    this.assertByte(value);
    this.bytes[offset] = value;
  }

  private toOffset(address: number): number {
    if (
      !Number.isInteger(address) ||
      address < WRAM_START ||
      address > WRAM_END
    ) {
      throw new RangeError(
        `Invalid WRAM address: ${address}. Expected 0xC000-0xDFFF.`,
      );
    }

    return address - WRAM_START;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid WRAM byte: ${value}. Expected an integer from 0x00 to 0xFF.`,
      );
    }
  }
}
