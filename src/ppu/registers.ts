import type { MemoryMappedDevice } from "../memory/memory-device";

export const PPU_REGISTER_ADDRESSES = {
  LCDC: 0xff40,
  STAT: 0xff41,
  SCY: 0xff42,
  SCX: 0xff43,
  LY: 0xff44,
  LYC: 0xff45,
  BGP: 0xff47,
  OBP0: 0xff48,
  OBP1: 0xff49,
  WY: 0xff4a,
  WX: 0xff4b,
} as const;

export type PpuMode = 0 | 1 | 2 | 3;

const STAT_WRITABLE_MASK = 0x78;
const STAT_READ_MASK = 0x80;

function assertByte(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`Invalid PPU register byte: ${value}.`);
  }
}

/**
 * DMG PPU register file.
 *
 * The PPU owns LY and the low three STAT status bits. CPU writes to LY are
 * ignored; mode and scanline are advanced by the PPU timing unit through
 * setMode() and setScanline(). Unimplemented addresses are rejected rather
 * than silently treated as PPU registers.
 *
 * Register storage starts at zero so the later PPU power-on/reset sequence
 * can explicitly apply the selected DMG startup state.
 */
export class DmgPpuRegisters implements MemoryMappedDevice {
  private lcdcValue = 0;
  private statInterruptEnable = 0;
  private scyValue = 0;
  private scxValue = 0;
  private lyValue = 0;
  private lycValue = 0;
  private bgpValue = 0;
  private obp0Value = 0;
  private obp1Value = 0;
  private wyValue = 0;
  private wxValue = 0;
  private modeValue: PpuMode = 0;

  get lcdc(): number { return this.lcdcValue; }
  get mode(): PpuMode { return this.modeValue; }
  get ly(): number { return this.lyValue; }
  get lyc(): number { return this.lycValue; }
  get coincidence(): boolean { return this.lyValue === this.lycValue; }
  get lcdEnabled(): boolean { return (this.lcdcValue & 0x80) !== 0; }

  read8(address: number): number {
    switch (address) {
      case PPU_REGISTER_ADDRESSES.LCDC:
        return this.lcdcValue;
      case PPU_REGISTER_ADDRESSES.STAT:
        return (
          STAT_READ_MASK |
          this.statInterruptEnable |
          (this.coincidence ? 0x04 : 0) |
          this.modeValue
        );
      case PPU_REGISTER_ADDRESSES.SCY:
        return this.scyValue;
      case PPU_REGISTER_ADDRESSES.SCX:
        return this.scxValue;
      case PPU_REGISTER_ADDRESSES.LY:
        return this.lyValue;
      case PPU_REGISTER_ADDRESSES.LYC:
        return this.lycValue;
      case PPU_REGISTER_ADDRESSES.BGP:
        return this.bgpValue;
      case PPU_REGISTER_ADDRESSES.OBP0:
        return this.obp0Value;
      case PPU_REGISTER_ADDRESSES.OBP1:
        return this.obp1Value;
      case PPU_REGISTER_ADDRESSES.WY:
        return this.wyValue;
      case PPU_REGISTER_ADDRESSES.WX:
        return this.wxValue;
      default:
        throw new RangeError(`Address 0x${address.toString(16)} is not a PPU register.`);
    }
  }

  write8(address: number, value: number): void {
    assertByte(value);

    switch (address) {
      case PPU_REGISTER_ADDRESSES.LCDC:
        this.lcdcValue = value;
        return;
      case PPU_REGISTER_ADDRESSES.STAT:
        this.statInterruptEnable = value & STAT_WRITABLE_MASK;
        return;
      case PPU_REGISTER_ADDRESSES.SCY:
        this.scyValue = value;
        return;
      case PPU_REGISTER_ADDRESSES.SCX:
        this.scxValue = value;
        return;
      case PPU_REGISTER_ADDRESSES.LY:
        // LY is read-only on DMG hardware.
        return;
      case PPU_REGISTER_ADDRESSES.LYC:
        this.lycValue = value;
        return;
      case PPU_REGISTER_ADDRESSES.BGP:
        this.bgpValue = value;
        return;
      case PPU_REGISTER_ADDRESSES.OBP0:
        this.obp0Value = value;
        return;
      case PPU_REGISTER_ADDRESSES.OBP1:
        this.obp1Value = value;
        return;
      case PPU_REGISTER_ADDRESSES.WY:
        this.wyValue = value;
        return;
      case PPU_REGISTER_ADDRESSES.WX:
        this.wxValue = value;
        return;
      default:
        throw new RangeError(`Address 0x${address.toString(16)} is not a PPU register.`);
    }
  }

  /** Called by the PPU timing unit when the current LCD mode changes. */
  setMode(mode: PpuMode): void {
    if (!Number.isInteger(mode) || mode < 0 || mode > 3) {
      throw new RangeError(`Invalid PPU mode: ${mode}.`);
    }
    this.modeValue = mode;
  }

  /** Called by the PPU timing unit at each scanline transition. */
  setScanline(line: number): void {
    if (!Number.isInteger(line) || line < 0 || line > 153) {
      throw new RangeError(`Invalid DMG scanline: ${line}. Expected 0-153.`);
    }
    this.lyValue = line;
  }
}
