import type { MemoryMappedDevice } from "../memory/memory-device";

export const CARTRIDGE_ROM_START = 0x0000;
export const CARTRIDGE_ROM_END = 0x7fff;
export const CARTRIDGE_RAM_START = 0xa000;
export const CARTRIDGE_RAM_END = 0xbfff;

export type CartridgeMapper = "ROM_ONLY" | "MBC1";

export interface CartridgeHeader {
  readonly title: string;
  readonly type: number;
  readonly romSizeCode: number;
  readonly ramSizeCode: number;
  readonly romBanks: number;
  readonly ramBytes: number;
  readonly mapper: CartridgeMapper;
}

const ROM_BANKS_BY_CODE: Record<number, number> = {
  0x00: 2, 0x01: 4, 0x02: 8, 0x03: 16, 0x04: 32,
  0x05: 64, 0x06: 128, 0x07: 256, 0x08: 512,
  0x52: 72, 0x53: 80, 0x54: 96,
};
const RAM_BYTES_BY_CODE: Record<number, number> = {
  0x00: 0, 0x01: 2 * 1024, 0x02: 8 * 1024,
  0x03: 32 * 1024, 0x04: 128 * 1024, 0x05: 64 * 1024,
};

/** ROM-only and MBC1 cartridge memory controller for original DMG software. */
export class DmgCartridge implements MemoryMappedDevice {
  readonly header: CartridgeHeader;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;
  private ramEnabled = false;
  private romBankLow = 1;
  private bankHigh = 0;
  private bankingMode = 0;

  constructor(image: Uint8Array) {
    if (!(image instanceof Uint8Array) || image.length < 0x150) {
      throw new RangeError("Cartridge image must contain at least the 0x150-byte DMG header.");
    }
    this.rom = image.slice();
    const type = image[0x147];
    const mapper: CartridgeMapper = type === 0x00 ? "ROM_ONLY"
      : type === 0x01 || type === 0x02 || type === 0x03 ? "MBC1"
      : (() => { throw new RangeError(`Unsupported cartridge type 0x${type.toString(16)}.`); })();
    const romSizeCode = image[0x148];
    const ramSizeCode = image[0x149];
    const romBanks = ROM_BANKS_BY_CODE[romSizeCode];
    const ramBytes = RAM_BYTES_BY_CODE[ramSizeCode];
    if (!romBanks || ramBytes === undefined) throw new RangeError("Unsupported cartridge ROM/RAM size code.");
    if (image.length < romBanks * 0x4000) {
      throw new RangeError(`ROM image is truncated: expected at least ${romBanks * 0x4000} bytes.`);
    }
    if (mapper === "ROM_ONLY" && romBanks > 2) throw new RangeError("ROM-only cartridges cannot exceed two ROM banks.");
    if ((type === 0x01) && ramBytes !== 0) throw new RangeError("MBC1 cartridge type 0x01 does not declare external RAM.");
    if ((type === 0x02 || type === 0x03) && ramBytes === 0) throw new RangeError("MBC1 RAM cartridge is missing declared RAM.");
    this.ram = new Uint8Array(ramBytes);
    const titleBytes = image.slice(0x134, 0x144);
    let title = "";
    for (const byte of titleBytes) {
      if (byte === 0) break;
      title += String.fromCharCode(byte);
    }
    this.header = { title, type, romSizeCode, ramSizeCode, romBanks, ramBytes, mapper };
  }

  read8(address: number): number {
    if (address >= CARTRIDGE_ROM_START && address <= CARTRIDGE_ROM_END) {
      const bank = this.selectRomBank(address < 0x4000);
      return this.rom[bank * 0x4000 + (address & 0x3fff)] ?? 0xff;
    }
    if (address >= CARTRIDGE_RAM_START && address <= CARTRIDGE_RAM_END) {
      if (this.ram.length === 0 || (this.header.mapper === "MBC1" && !this.ramEnabled)) return 0xff;
      const bank = this.header.mapper === "MBC1" && this.bankingMode === 1 ? this.bankHigh & 0x03 : 0;
      const offset = bank * 0x2000 + (address - CARTRIDGE_RAM_START);
      return this.ram[offset % this.ram.length] ?? 0xff;
    }
    throw new RangeError(`Invalid cartridge address: 0x${address.toString(16)}.`);
  }

  write8(address: number, value: number): void {
    this.assertByte(value);
    if (address >= CARTRIDGE_ROM_START && address <= CARTRIDGE_ROM_END) {
      if (this.header.mapper === "ROM_ONLY") return;
      if (address < 0x2000) this.ramEnabled = (value & 0x0f) === 0x0a;
      else if (address < 0x4000) this.romBankLow = value & 0x1f || 1;
      else if (address < 0x6000) this.bankHigh = value & 0x03;
      else this.bankingMode = value & 0x01;
      return;
    }
    if (address >= CARTRIDGE_RAM_START && address <= CARTRIDGE_RAM_END) {
      if (this.ram.length === 0 || (this.header.mapper === "MBC1" && !this.ramEnabled)) return;
      const bank = this.header.mapper === "MBC1" && this.bankingMode === 1 ? this.bankHigh & 0x03 : 0;
      const offset = bank * 0x2000 + (address - CARTRIDGE_RAM_START);
      if (offset < this.ram.length) this.ram[offset] = value;
      return;
    }
    throw new RangeError(`Invalid cartridge address: 0x${address.toString(16)}.`);
  }

  exportRam(): Uint8Array { return this.ram.slice(); }

  importRam(data: Uint8Array): void {
    if (data.length !== this.ram.length) throw new RangeError(`Save RAM length mismatch: expected ${this.ram.length} bytes.`);
    this.ram.set(data);
  }

  private selectRomBank(fixedWindow: boolean): number {
    if (this.header.mapper === "ROM_ONLY") return fixedWindow ? 0 : 1;
    const upper = this.bankingMode === 0 || !fixedWindow ? this.bankHigh << 5 : 0;
    let bank = fixedWindow ? upper : upper | this.romBankLow;
    if (!fixedWindow && (bank & 0x1f) === 0) bank += 1;
    return bank % this.header.romBanks;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Cartridge value must be a byte.");
  }
}
