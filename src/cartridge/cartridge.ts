import type { MemoryMappedDevice } from "../memory/memory-device";

export const CARTRIDGE_ROM_START = 0x0000;
export const CARTRIDGE_ROM_END = 0x7fff;
export const CARTRIDGE_RAM_START = 0xa000;
export const CARTRIDGE_RAM_END = 0xbfff;
export const MBC3_RTC_REGISTER_START = 0x08;
export const MBC3_RTC_REGISTER_END = 0x0c;

export type CartridgeMapper = "ROM_ONLY" | "MBC1" | "MBC2" | "MBC3" | "MBC5";

export interface CartridgeHeader {
  readonly title: string;
  readonly type: number;
  readonly romSizeCode: number;
  readonly ramSizeCode: number;
  readonly romBanks: number;
  readonly ramBytes: number;
  readonly mapper: CartridgeMapper;
  readonly battery: boolean;
  readonly hasRtc: boolean;
  readonly rumble: boolean;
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
const SAVE_MAGIC = [0x53, 0x47, 0x42, 0x53]; // "SGBS"
const SAVE_HEADER_BYTES = 10;
const RTC_SECONDS_PER_DAY = 86_400;
const RTC_HALT = 0x40;
const RTC_DAY_CARRY = 0x80;

interface CartridgeTypeInfo {
  mapper: CartridgeMapper;
  ram: boolean;
  battery: boolean;
  rtc?: boolean;
  rumble?: boolean;
}
const CARTRIDGE_TYPES: Record<number, CartridgeTypeInfo> = {
  0x00: { mapper: "ROM_ONLY", ram: false, battery: false },
  0x08: { mapper: "ROM_ONLY", ram: true, battery: false },
  0x09: { mapper: "ROM_ONLY", ram: true, battery: true },
  0x01: { mapper: "MBC1", ram: false, battery: false },
  0x05: { mapper: "MBC2", ram: true, battery: false },
  0x06: { mapper: "MBC2", ram: true, battery: true },
  0x02: { mapper: "MBC1", ram: true, battery: false },
  0x03: { mapper: "MBC1", ram: true, battery: true },
  0x0f: { mapper: "MBC3", ram: false, battery: true, rtc: true },
  0x10: { mapper: "MBC3", ram: true, battery: true, rtc: true },
  0x11: { mapper: "MBC3", ram: false, battery: false },
  0x12: { mapper: "MBC3", ram: true, battery: false },
  0x13: { mapper: "MBC3", ram: true, battery: true },
  0x19: { mapper: "MBC5", ram: false, battery: false },
  0x1a: { mapper: "MBC5", ram: true, battery: false },
  0x1b: { mapper: "MBC5", ram: true, battery: true },
  0x1c: { mapper: "MBC5", ram: false, battery: false, rumble: true },
  0x1d: { mapper: "MBC5", ram: true, battery: false, rumble: true },
  0x1e: { mapper: "MBC5", ram: true, battery: true, rumble: true },
};

/**
 * DMG cartridge controller for ROM-only, MBC1, MBC3 and MBC5 images.
 * RTC advances only when the host explicitly calls tickRtc(), keeping tests
 * deterministic and allowing the frontend to provide elapsed wall-clock time.
 */
export class DmgCartridge implements MemoryMappedDevice {
  readonly header: CartridgeHeader;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;
  private ramEnabled = false;
  private mbc1RomLow = 1;
  private mbc1BankHigh = 0;
  private mbc1Mode = 0;
  private mbc2RomBank = 1;
  private mbc3RomBank = 1;
  private mbc3Selection = 0;
  private mbc3LatchWrite = 0xff;
  private mbc5RomBank = 1;
  private mbc5RamBank = 0;
  private readonly rtc = new Uint8Array(5); // seconds, minutes, hours, day low, day high
  private readonly latchedRtc = new Uint8Array(5);
  private rtcLatched = false;

  constructor(image: Uint8Array) {
    if (!(image instanceof Uint8Array) || image.length < 0x150) {
      throw new RangeError("Cartridge image must contain at least the 0x150-byte DMG header.");
    }
    this.rom = image.slice();
    const type = image[0x147];
    const typeInfo = CARTRIDGE_TYPES[type];
    if (!typeInfo) throw new RangeError(`Unsupported cartridge type 0x${type.toString(16)}.`);
    const romSizeCode = image[0x148];
    const ramSizeCode = image[0x149];
    const romBanks = ROM_BANKS_BY_CODE[romSizeCode];
    const declaredRamBytes = RAM_BYTES_BY_CODE[ramSizeCode];
    const ramBytes = typeInfo.mapper === "MBC2" ? 512 : declaredRamBytes;
    if (!romBanks || declaredRamBytes === undefined) throw new RangeError("Unsupported cartridge ROM/RAM size code.");
    if (image.length < romBanks * 0x4000) {
      throw new RangeError(`ROM image is truncated: expected at least ${romBanks * 0x4000} bytes.`);
    }
    if (typeInfo.mapper === "ROM_ONLY" && (romBanks > 2 || (type === 0x00 && ramBytes !== 0))) {
      throw new RangeError("ROM-only cartridges must contain exactly two ROM banks; type 0x00 cannot declare RAM.");
    }
    if (!typeInfo.ram && ramBytes !== 0) throw new RangeError("Cartridge type does not declare external RAM.");
    if (typeInfo.ram && ramBytes === 0) throw new RangeError("Cartridge type requires external RAM but the header declares none.");
    if (typeInfo.mapper === "MBC2" && romBanks > 16) throw new RangeError("MBC2 cannot address more than 16 ROM banks.");
    if (typeInfo.mapper === "MBC1" && romBanks > 128) throw new RangeError("MBC1 cannot address more than 128 ROM banks.");
    if (typeInfo.mapper === "MBC3" && romBanks > 128) throw new RangeError("MBC3 cannot address more than 128 ROM banks.");
    this.ram = new Uint8Array(ramBytes);
    const titleBytes = image.slice(0x134, 0x144);
    let title = "";
    for (const byte of titleBytes) {
      if (byte === 0) break;
      title += String.fromCharCode(byte);
    }
    this.header = {
      title, type, romSizeCode, ramSizeCode, romBanks, ramBytes,
      mapper: typeInfo.mapper, battery: typeInfo.battery,
      hasRtc: typeInfo.rtc ?? false, rumble: typeInfo.rumble ?? false,
    };
  }

  read8(address: number): number {
    if (address >= CARTRIDGE_ROM_START && address <= CARTRIDGE_ROM_END) {
      const bank = this.selectRomBank(address < 0x4000);
      return this.rom[bank * 0x4000 + (address & 0x3fff)] ?? 0xff;
    }
    if (address >= CARTRIDGE_RAM_START && address <= CARTRIDGE_RAM_END) {
      return this.readExternal(address - CARTRIDGE_RAM_START);
    }
    throw new RangeError(`Invalid cartridge address: 0x${address.toString(16)}.`);
  }

  write8(address: number, value: number): void {
    this.assertByte(value);
    if (address >= CARTRIDGE_ROM_START && address <= CARTRIDGE_ROM_END) {
      this.writeControl(address, value);
      return;
    }
    if (address >= CARTRIDGE_RAM_START && address <= CARTRIDGE_RAM_END) {
      this.writeExternal(address - CARTRIDGE_RAM_START, value);
      return;
    }
    throw new RangeError(`Invalid cartridge address: 0x${address.toString(16)}.`);
  }

  /** Advance the MBC3 RTC by whole seconds; halted clocks do not advance. */
  tickRtc(seconds = 1): void {
    if (!Number.isInteger(seconds) || seconds < 0) throw new RangeError("RTC elapsed seconds must be a non-negative integer.");
    if (!this.header.hasRtc || seconds === 0 || (this.rtc[4] & RTC_HALT) !== 0) return;
    const current = this.rtc[0] + this.rtc[1] * 60 + this.rtc[2] * 3600 +
      (((this.rtc[4] & 1) << 8) | this.rtc[3]) * RTC_SECONDS_PER_DAY;
    const next = current + seconds;
    const max = 512 * RTC_SECONDS_PER_DAY;
    const wrapped = next >= max;
    const normalized = next % max;
    const days = Math.floor(normalized / RTC_SECONDS_PER_DAY);
    const daySeconds = normalized % RTC_SECONDS_PER_DAY;
    this.rtc[0] = daySeconds % 60;
    this.rtc[1] = Math.floor(daySeconds / 60) % 60;
    this.rtc[2] = Math.floor(daySeconds / 3600);
    this.rtc[3] = days & 0xff;
    this.rtc[4] = (this.rtc[4] & RTC_HALT) | ((days >>> 8) & 1) |
      ((wrapped || (this.rtc[4] & RTC_DAY_CARRY) !== 0) ? RTC_DAY_CARRY : 0);
  }

  /** Export raw cartridge RAM for legacy save callers. */
  exportRam(): Uint8Array { return this.ram.slice(); }

  /** Import raw cartridge RAM. RTC state is preserved. */
  importRam(data: Uint8Array): void {
    if (!(data instanceof Uint8Array) || data.length !== this.ram.length) {
      throw new RangeError(`Save RAM length mismatch: expected ${this.ram.length} bytes.`);
    }
    this.ram.set(data);
  }

  /** Export RAM plus RTC registers in a versioned, mapper-independent save blob. */
  exportSave(): Uint8Array {
    const save = new Uint8Array(SAVE_HEADER_BYTES + this.ram.length);
    save.set(SAVE_MAGIC, 0);
    save[4] = 1;
    save.set(this.rtc, 5);
    save.set(this.ram, SAVE_HEADER_BYTES);
    return save;
  }

  importSave(data: Uint8Array): void {
    if (!(data instanceof Uint8Array) || data.length !== SAVE_HEADER_BYTES + this.ram.length ||
      SAVE_MAGIC.some((byte, index) => data[index] !== byte) || data[4] !== 1) {
      throw new RangeError("Invalid or incompatible cartridge save data.");
    }
    for (let i = 0; i < 5; i += 1) this.rtc[i] = this.header.hasRtc ? data[5 + i] : 0;
    this.rtc[0] %= 60; this.rtc[1] %= 60; this.rtc[2] %= 24;
    this.ram.set(data.subarray(SAVE_HEADER_BYTES));
    this.rtcLatched = false;
  }

  private writeControl(address: number, value: number): void {
    switch (this.header.mapper) {
      case "ROM_ONLY": return;
      case "MBC1":
        if (address < 0x2000) this.ramEnabled = (value & 0x0f) === 0x0a;
        else if (address < 0x4000) this.mbc1RomLow = value & 0x1f || 1;
        else if (address < 0x6000) this.mbc1BankHigh = value & 0x03;
        else this.mbc1Mode = value & 1;
        return;
      case "MBC2":
        if (address < 0x4000) {
          if ((address & 0x0100) === 0) this.ramEnabled = (value & 0x0f) === 0x0a;
          else this.mbc2RomBank = (value & 0x0f) || 1;
        }
        return;
      case "MBC3":
        if (address < 0x2000) this.ramEnabled = (value & 0x0f) === 0x0a;
        else if (address < 0x4000) this.mbc3RomBank = (value & 0x7f) || 1;
        else if (address < 0x6000) this.mbc3Selection = value;
        else {
          if (this.mbc3LatchWrite === 0 && value === 1 && this.header.hasRtc) {
            this.latchedRtc.set(this.rtc);
            this.rtcLatched = true;
          }
          this.mbc3LatchWrite = value;
        }
        return;
      case "MBC5":
        if (address < 0x2000) this.ramEnabled = (value & 0x0f) === 0x0a;
        else if (address < 0x3000) this.mbc5RomBank = (this.mbc5RomBank & 0x100) | value;
        else if (address < 0x4000) this.mbc5RomBank = (this.mbc5RomBank & 0xff) | ((value & 1) << 8);
        else if (address < 0x6000) this.mbc5RamBank = value & (this.header.rumble ? 0x07 : 0x0f);
        return;
    }
  }

  private readExternal(offset: number): number {
    if ((this.header.mapper !== "ROM_ONLY" && !this.ramEnabled) || (this.ram.length === 0 && this.header.mapper !== "MBC3")) return 0xff;
    if (this.header.mapper === "MBC2") return 0xf0 | (this.ram[offset & 0x01ff] & 0x0f);
    if (this.header.mapper === "MBC3" && this.mbc3Selection >= 0x08 && this.mbc3Selection <= 0x0c) {
      if (!this.header.hasRtc) return 0xff;
      const regs = this.rtcLatched ? this.latchedRtc : this.rtc;
      return regs[this.mbc3Selection - 0x08];
    }
    const bank = this.selectedRamBank();
    if (this.ram.length === 0) return 0xff;
    const index = bank * 0x2000 + offset;
    return this.ram[index % this.ram.length] ?? 0xff;
  }

  private writeExternal(offset: number, value: number): void {
    if (this.header.mapper !== "ROM_ONLY" && !this.ramEnabled) return;
    if (this.header.mapper === "MBC2") { this.ram[offset & 0x01ff] = value & 0x0f; return; }
    if (this.header.mapper === "MBC3" && this.mbc3Selection >= 0x08 && this.mbc3Selection <= 0x0c) {
      if (this.header.hasRtc) this.writeRtcRegister(this.mbc3Selection - 0x08, value);
      return;
    }
    if (this.ram.length === 0) return;
    const index = this.selectedRamBank() * 0x2000 + offset;
    if (index < this.ram.length) this.ram[index] = value;
  }

  private selectedRamBank(): number {
    if (this.header.mapper === "MBC1") return this.mbc1Mode === 1 ? this.mbc1BankHigh & 3 : 0;
    if (this.header.mapper === "MBC3") return this.mbc3Selection <= 3 ? this.mbc3Selection : 0;
    if (this.header.mapper === "MBC5") return this.mbc5RamBank;
    return 0;
  }

  private writeRtcRegister(index: number, value: number): void {
    switch (index) {
      case 0: this.rtc[0] = value % 60; break;
      case 1: this.rtc[1] = value % 60; break;
      case 2: this.rtc[2] = value % 24; break;
      case 3: this.rtc[3] = value; break;
      case 4: this.rtc[4] = value & 0xc1; break;
    }
  }

  private selectRomBank(fixedWindow: boolean): number {
    let bank = 0;
    switch (this.header.mapper) {
      case "ROM_ONLY": bank = fixedWindow ? 0 : 1; break;
      case "MBC1": {
        const upper = this.mbc1Mode === 0 || !fixedWindow ? this.mbc1BankHigh << 5 : 0;
        bank = fixedWindow ? upper : upper | this.mbc1RomLow;
        if (!fixedWindow && (bank & 0x1f) === 0) bank += 1;
        break;
      }
      case "MBC2": bank = fixedWindow ? 0 : this.mbc2RomBank; break;
      case "MBC3": bank = fixedWindow ? 0 : this.mbc3RomBank; break;
      case "MBC5": bank = fixedWindow ? 0 : this.mbc5RomBank; break;
    }
    return bank % this.header.romBanks;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError("Cartridge value must be a byte.");
    }
  }
}
