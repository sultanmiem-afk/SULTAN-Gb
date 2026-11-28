import type { MemoryMappedDevice } from "./memory-device";

/** DMG Object Attribute Memory occupies FE00-FE9F. */
export const OAM_START = 0xfe00;
export const OAM_END = 0xfe9f;
export const OAM_ENTRY_SIZE = 4;
export const OAM_ENTRY_COUNT = 40;
export const OAM_SIZE = OAM_END - OAM_START + 1;

/**
 * The DMG sprite attribute table: 40 entries of four bytes each.
 *
 * Each entry stores Y position, X position, tile index, and attribute flags.
 * This device provides raw byte storage; PPU interpretation and DMA transfer
 * behavior are handled by later hardware integration.
 */
export class DmgOam implements MemoryMappedDevice {
  private readonly bytes = new Uint8Array(OAM_SIZE);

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
      address < OAM_START ||
      address > OAM_END
    ) {
      throw new RangeError(
        `Invalid OAM address: ${address}. Expected 0xFE00-0xFE9F.`,
      );
    }

    return address - OAM_START;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid OAM byte: ${value}. Expected an integer from 0x00 to 0xFF.`,
      );
    }
  }
}
