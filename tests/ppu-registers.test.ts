import { describe, expect, it } from "vitest";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "../src/ppu/registers";

describe("DmgPpuRegisters", () => {
  it("starts with deterministic zeroed register storage", () => {
    const ppu = new DmgPpuRegisters();
    for (const address of Object.values(R)) {
      if (address !== R.STAT) expect(ppu.read8(address)).toBe(0);
    }
    expect(ppu.read8(R.STAT)).toBe(0x84);
    expect(ppu.lcdEnabled).toBe(false);
  });

  it("stores LCDC and exposes the LCD enable bit", () => {
    const ppu = new DmgPpuRegisters();
    ppu.write8(R.LCDC, 0xf3);
    expect(ppu.read8(R.LCDC)).toBe(0xf3);
    expect(ppu.lcdEnabled).toBe(true);
  });

  it("keeps STAT status bits read-only and forces bit 7 high", () => {
    const ppu = new DmgPpuRegisters();
    ppu.setMode(3);
    ppu.setScanline(12);
    ppu.write8(R.LYC, 12);
    ppu.write8(R.STAT, 0xff);
    expect(ppu.read8(R.STAT)).toBe(0xff);
    ppu.setMode(0);
    expect(ppu.read8(R.STAT)).toBe(0xfc);
  });

  it("updates coincidence dynamically as LY and LYC change", () => {
    const ppu = new DmgPpuRegisters();
    ppu.write8(R.LYC, 7);
    ppu.setScanline(6);
    expect(ppu.read8(R.STAT) & 0x04).toBe(0);
    ppu.setScanline(7);
    expect(ppu.read8(R.STAT) & 0x04).toBe(0x04);
    ppu.write8(R.LYC, 8);
    expect(ppu.read8(R.STAT) & 0x04).toBe(0);
  });

  it("ignores CPU writes to LY", () => {
    const ppu = new DmgPpuRegisters();
    ppu.setScanline(42);
    ppu.write8(R.LY, 99);
    expect(ppu.read8(R.LY)).toBe(42);
  });

  it("stores scroll, palette, and window registers independently", () => {
    const ppu = new DmgPpuRegisters();
    const values = new Map<number, number>([
      [R.SCY, 0x12], [R.SCX, 0x34], [R.BGP, 0xe4],
      [R.OBP0, 0x1b], [R.OBP1, 0xe1], [R.WY, 0x56], [R.WX, 0x78],
    ]);
    for (const [address, value] of values) ppu.write8(address, value);
    for (const [address, value] of values) expect(ppu.read8(address)).toBe(value);
  });

  it("rejects invalid addresses, bytes, modes, and scanlines", () => {
    const ppu = new DmgPpuRegisters();
    expect(() => ppu.read8(0xff46)).toThrow(RangeError);
    expect(() => ppu.write8(0xff46, 0)).toThrow(RangeError);
    expect(() => ppu.write8(R.LCDC, 256)).toThrow(RangeError);
    expect(() => ppu.setMode(4 as never)).toThrow(RangeError);
    expect(() => ppu.setScanline(154)).toThrow(RangeError);
  });
});
