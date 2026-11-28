import type { MemoryMappedDevice } from "./memory-device";

export const OAM_DMA_ADDRESS = 0xff46;
export const OAM_DMA_BYTES = 160;
export const OAM_DMA_T_CYCLES_PER_BYTE = 4;

export interface DmaMemoryPort {
  read8(address: number): number;
  write8(address: number, value: number): void;
}

/**
 * DMG OAM DMA controller. A transfer copies one byte every four T-cycles
 * from XX00-XX9F into FE00-FE9F (640 T-cycles total).
 */
export class DmgOamDma implements MemoryMappedDevice {
  private sourcePage = 0xff;
  private active = false;
  private cycleRemainder = 0;
  private byteIndex = 0;

  constructor(private readonly source: Pick<DmaMemoryPort, "read8">, private readonly oam: Pick<DmaMemoryPort, "write8">) {}

  get isActive(): boolean { return this.active; }
  get bytesTransferred(): number { return this.byteIndex; }

  read8(address: number): number {
    this.assertAddress(address);
    return this.sourcePage;
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
    this.sourcePage = value;
    this.byteIndex = 0;
    this.cycleRemainder = 0;
    this.active = true;
  }

  tick(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) throw new RangeError("DMA T-cycles must be a non-negative integer.");
    if (!this.active || tCycles === 0) return;
    this.cycleRemainder += tCycles;
    while (this.active && this.cycleRemainder >= OAM_DMA_T_CYCLES_PER_BYTE) {
      this.cycleRemainder -= OAM_DMA_T_CYCLES_PER_BYTE;
      const sourceAddress = (this.sourcePage << 8) | this.byteIndex;
      const value = this.source.read8(sourceAddress);
      if (!Number.isInteger(value) || value < 0 || value > 0xff) {
        throw new RangeError(`DMA source returned invalid byte at 0x${sourceAddress.toString(16)}.`);
      }
      this.oam.write8(0xfe00 + this.byteIndex, value);
      this.byteIndex += 1;
      if (this.byteIndex === OAM_DMA_BYTES) this.active = false;
    }
  }

  private assertAddress(address: number): void {
    if (address !== OAM_DMA_ADDRESS) throw new RangeError(`Invalid OAM DMA address: 0x${address.toString(16)}.`);
  }
  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("OAM DMA value must be a byte.");
  }
}
