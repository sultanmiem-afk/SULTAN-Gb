import type { MemoryMappedDevice } from "./memory-device";

/** DMG FEA0-FEFF unusable region: reads FF, writes have no effect. */
export class DmgUnusableMemory implements MemoryMappedDevice {
  read8(address: number): number { this.assertAddress(address); return 0xff; }
  write8(address: number, value: number): void { this.assertAddress(address); if (!Number.isInteger(value)||value<0||value>255) throw new RangeError("Memory value must be a byte."); }
  private assertAddress(address:number):void {
    if(!Number.isInteger(address)||address<0xfea0||address>0xfeff) throw new RangeError("Invalid unusable memory address.");
  }
}
