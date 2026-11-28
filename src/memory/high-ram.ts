import type { MemoryMappedDevice } from "./memory-device";

/** DMG High RAM occupies 127 bytes at FF80-FFFE. */
export const HRAM_START = 0xff80;
export const HRAM_END = 0xfffe;
export const HRAM_SIZE = HRAM_END - HRAM_START + 1;

export class DmgHighRam implements MemoryMappedDevice {
  private readonly bytes = new Uint8Array(HRAM_SIZE);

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
      address < HRAM_START ||
      address > HRAM_END
    ) {
      throw new RangeError(
        `Invalid HRAM address: ${address}. Expected 0xFF80-0xFFFE.`,
      );
    }

    return address - HRAM_START;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid HRAM byte: ${value}. Expected an integer from 0x00 to 0xFF.`,
      );
    }
  }
}
