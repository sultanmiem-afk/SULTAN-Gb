import type { MemoryMappedDevice } from "./memory-device";

/** DMG video RAM occupies 8 KiB at 8000-9FFF. */
export const VRAM_START = 0x8000;
export const VRAM_END = 0x9fff;
export const VRAM_SIZE = VRAM_END - VRAM_START + 1;

/**
 * 8 KiB of DMG video RAM used by tile data and tile maps.
 *
 * The device accepts absolute VRAM addresses. PPU-mode access restrictions
 * are intentionally deferred until PPU mode state is available for integration.
 */
export class DmgVideoRam implements MemoryMappedDevice {
  private readonly bytes = new Uint8Array(VRAM_SIZE);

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
      address < VRAM_START ||
      address > VRAM_END
    ) {
      throw new RangeError(
        `Invalid VRAM address: ${address}. Expected 0x8000-0x9FFF.`,
      );
    }

    return address - VRAM_START;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid VRAM byte: ${value}. Expected an integer from 0x00 to 0xFF.`,
      );
    }
  }
}
