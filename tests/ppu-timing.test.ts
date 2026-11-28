import { describe, expect, it } from "vitest";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "../src/ppu/registers";
import { DmgPpuTiming } from "../src/ppu/timing";

function createPpu() {
  const registers = new DmgPpuRegisters();
  const interrupts = new DmgInterruptFlags();
  const timing = new DmgPpuTiming(registers, interrupts);
  return { registers, interrupts, timing };
}

describe("DmgPpuTiming", () => {
  it("starts LCD operation in Mode 2 at line zero", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.timing.step(0);
    expect(ppu.registers.ly).toBe(0);
    expect(ppu.registers.mode).toBe(2);
    expect(ppu.timing.currentDot).toBe(0);
  });

  it("follows the 80/172/204-dot visible-line mode schedule", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.timing.step(79);
    expect(ppu.registers.mode).toBe(2);
    ppu.timing.step(1);
    expect(ppu.registers.mode).toBe(3);
    ppu.timing.step(172);
    expect(ppu.registers.mode).toBe(0);
    ppu.timing.step(204);
    expect(ppu.registers.ly).toBe(1);
    expect(ppu.registers.mode).toBe(2);
    expect(ppu.timing.currentDot).toBe(0);
  });

  it("requests VBlank exactly when line 144 begins", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.timing.step(143 * 456);
    expect(ppu.registers.ly).toBe(143);
    expect(ppu.registers.mode).toBe(2);
    expect(ppu.interrupts.isRequested(InterruptSource.VBlank)).toBe(false);
    ppu.timing.step(456);
    expect(ppu.registers.ly).toBe(144);
    expect(ppu.registers.mode).toBe(1);
    expect(ppu.interrupts.isRequested(InterruptSource.VBlank)).toBe(true);
  });

  it("wraps from line 153 to line zero after a 154-line frame", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.timing.step(154 * 456);
    expect(ppu.registers.ly).toBe(0);
    expect(ppu.registers.mode).toBe(2);
    expect(ppu.timing.currentDot).toBe(0);
    expect(ppu.interrupts.isRequested(InterruptSource.VBlank)).toBe(true);
  });

  it("requests STAT on a rising edge and does not repeat while held high", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.registers.write8(R.STAT, 0x20);
    ppu.timing.step(0);
    expect(ppu.interrupts.isRequested(InterruptSource.LcdStat)).toBe(true);

    ppu.interrupts.clear(InterruptSource.LcdStat);
    ppu.timing.step(10);
    expect(ppu.interrupts.isRequested(InterruptSource.LcdStat)).toBe(false);

    ppu.registers.write8(R.STAT, 0);
    ppu.timing.step(1);
    ppu.registers.write8(R.STAT, 0x20);
    ppu.timing.step(1);
    expect(ppu.interrupts.isRequested(InterruptSource.LcdStat)).toBe(true);
  });

  it("raises Mode 0 STAT interrupt at the transfer boundary", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.registers.write8(R.STAT, 0x08);
    ppu.timing.step(252);
    expect(ppu.registers.mode).toBe(0);
    expect(ppu.interrupts.isRequested(InterruptSource.LcdStat)).toBe(true);
  });

  it("resets LY and mode when LCD is disabled, then restarts at Mode 2", () => {
    const ppu = createPpu();
    ppu.registers.write8(R.LCDC, 0x80);
    ppu.timing.step(456 * 4 + 100);
    expect(ppu.registers.ly).toBe(4);

    ppu.registers.write8(R.LCDC, 0);
    ppu.timing.step(0);
    expect(ppu.registers.ly).toBe(0);
    expect(ppu.registers.mode).toBe(0);
    expect(ppu.timing.currentDot).toBe(0);

    ppu.registers.write8(R.LCDC, 0x80);
    ppu.timing.step(0);
    expect(ppu.registers.mode).toBe(2);
    expect(ppu.registers.ly).toBe(0);
  });

  it("rejects negative, fractional, and non-finite dot counts", () => {
    const ppu = createPpu();
    expect(() => ppu.timing.step(-1)).toThrow(RangeError);
    expect(() => ppu.timing.step(0.5)).toThrow(RangeError);
    expect(() => ppu.timing.step(Number.NaN)).toThrow(RangeError);
  });
});
