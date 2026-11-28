import type { MemoryMappedDevice } from "../memory/memory-device";

export const DMG_BOOT_ROM_SIZE = 0x100;
export const BOOT_ROM_DISABLE_ADDRESS = 0xff50;

/** Optional 256-byte DMG boot-ROM overlay for 0000-00FF. */
export class DmgBootRom implements MemoryMappedDevice {
  readonly image: Uint8Array;
  private enabled = true;

  constructor(image: Uint8Array, private readonly cartridge: MemoryMappedDevice) {
    if (!(image instanceof Uint8Array) || image.length !== DMG_BOOT_ROM_SIZE) {
      throw new RangeError("DMG boot ROM must be exactly 256 bytes.");
    }
    this.image = image.slice();
  }

  get isEnabled(): boolean { return this.enabled; }

  read8(address: number): number {
    this.assertAddress(address);
    if (this.enabled && address < DMG_BOOT_ROM_SIZE) return this.image[address];
    return this.cartridge.read8(address);
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
    // MBC control writes still reach the cartridge while boot ROM is mapped.
    this.cartridge.write8(address, value);
  }

  disable(): void { this.enabled = false; }

  private assertAddress(address: number): void {
    if (!Number.isInteger(address) || address < 0 || address > 0x7fff) {
      throw new RangeError("Boot-ROM overlay address must be in 0000-7FFF.");
    }
  }
  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Boot-ROM value must be a byte.");
  }
}

/** FF50 one-way boot-ROM disable register. */
export class DmgBootRomControl implements MemoryMappedDevice {
  constructor(private readonly bootRom: DmgBootRom) {}
  read8(address: number): number {
    this.assertAddress(address);
    return this.bootRom.isEnabled ? 0xfe : 0xff;
  }
  write8(address: number, value: number): void {
    this.assertAddress(address);
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("FF50 value must be a byte.");
    if (value !== 0) this.bootRom.disable();
  }
  private assertAddress(address: number): void {
    if (address !== BOOT_ROM_DISABLE_ADDRESS) throw new RangeError("Invalid boot-ROM control address.");
  }
}
