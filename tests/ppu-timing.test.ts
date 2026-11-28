import { describe, expect, it } from "vitest";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";
import { DmgOam } from "../src/memory/oam";
import { DmgVideoRam } from "../src/memory/video-ram";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "../src/ppu/registers";
import { DmgPpuScanlineRenderer } from "../src/ppu/scanline-renderer";
import { DmgPpuTiming } from "../src/ppu/timing";
import { DmgBackgroundPixelPipeline } from "../src/ppu/background-pipeline";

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

  it("renders the scanline through the active PPU timing pipeline", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);

    registers.write8(R.LCDC, 0x91);
    registers.write8(R.BGP, 0xe4);
    // Tile 1: every pixel has raw color ID 2.
    for (let row = 0; row < 8; row += 1) {
      vram.write8(0x8010 + row * 2, 0x00);
      vram.write8(0x8011 + row * 2, 0xff);
    }
    vram.write8(0x9800, 1);

    const backgroundDots = new DmgBackgroundPixelPipeline(registers, vram).renderLine(0).dots;
    const transferEnd = 80 + Math.max(172, backgroundDots);
    timing.step(92);
    expect(renderer.backgroundColorIds[0]).toBe(0);
    timing.step(1);
    expect(renderer.backgroundColorIds[0]).toBe(2);
    expect(renderer.framebuffer[0]).toBe(2);
    expect(registers.mode).toBe(3);
    timing.step(transferEnd - 93);
    expect(registers.mode).toBe(0);
  });

  it("increments the internal window row only on visible window lines", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);

    registers.write8(R.LCDC, 0xf1);
    registers.write8(R.BGP, 0xe4);
    registers.write8(R.WY, 1);
    registers.write8(R.WX, 7);
    // Window map uses tile 1; row zero is color 1, row one is color 3.
    vram.write8(0x9c00, 1);
    for (let row = 0; row < 8; row += 1) {
      vram.write8(0x8010 + row * 2, row === 0 ? 0xff : 0xff);
      vram.write8(0x8011 + row * 2, row === 0 ? 0x00 : 0xff);
    }

    timing.step(456); // line zero is above WY; window row must not advance
    timing.step(456); // line one renders with window row zero
    expect(renderer.backgroundColorIds[0]).toBe(1);
    timing.step(456); // line two renders with window row one
    expect(renderer.backgroundColorIds[0]).toBe(3);
  });

  it("does not advance the window row when the window never started on that line", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);

    registers.write8(R.LCDC, 0xf1);
    registers.write8(R.BGP, 0xe4);
    registers.write8(R.WY, 0);
    registers.write8(R.WX, 167); // Window is off-screen when line 0 begins.
    vram.write8(0x9c00, 1);
    for (let row = 0; row < 8; row += 1) {
      vram.write8(0x8010 + row * 2, 0xff);
      vram.write8(0x8011 + row * 2, row === 0 ? 0x00 : 0xff);
    }

    timing.step(80); // Capture line 0's window state.
    registers.write8(R.WX, 7); // Changing WX after transfer begins must not fake a fetch.
    timing.step(376);
    timing.step(456); // Line 1 uses window row zero.
    expect(renderer.framebuffer[160]).toBe(1);
  });

  it("extends Mode 3 when fine SCX scrolling adds FIFO discard work", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);

    registers.write8(R.LCDC, 0x91);
    registers.write8(R.SCX, 7);
    const backgroundDots = new DmgBackgroundPixelPipeline(registers, vram).renderLine(0).dots;
    const transferEnd = 80 + Math.max(172, backgroundDots);
    timing.step(transferEnd - 1);
    expect(registers.mode).toBe(3);
    timing.step(1);
    expect(registers.mode).toBe(0);
    expect(timing.currentDot).toBe(transferEnd);
  });

  it("streams sprite composition with the background pixel output", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);
    registers.write8(R.LCDC, 0x93);
    registers.write8(R.BGP, 0xe4);
    registers.write8(R.OBP0, 0xe4);
    vram.write8(0x9800, 1);
    for (let row = 0; row < 8; row += 1) {
      vram.write8(0x8010 + row * 2, 0xff);
      vram.write8(0x8011 + row * 2, 0x00);
      vram.write8(0x8020 + row * 2, 0x00);
      vram.write8(0x8021 + row * 2, 0xff);
    }
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 2);

    timing.step(104);
    expect(renderer.backgroundColorIds[0]).toBe(1);
    expect(renderer.framebuffer[0]).toBe(2);
    expect(registers.mode).toBe(3);
  });

  it("keeps a behind-background sprite hidden during streamed output", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);
    registers.write8(R.LCDC, 0x93);
    registers.write8(R.BGP, 0xe4);
    registers.write8(R.OBP0, 0xe4);
    vram.write8(0x9800, 1);
    for (let row = 0; row < 8; row += 1) {
      vram.write8(0x8010 + row * 2, 0xff);
      vram.write8(0x8011 + row * 2, 0x00);
      vram.write8(0x8020 + row * 2, 0x00);
      vram.write8(0x8021 + row * 2, 0xff);
    }
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 2);
    oam.write8(0xfe03, 0x80);

    timing.step(105);
    expect(renderer.backgroundColorIds[0]).toBe(1);
    expect(renderer.framebuffer[0]).toBe(1);
  });

  it("keeps the 172-dot Mode 3 baseline when BG output is disabled", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const renderer = new DmgPpuScanlineRenderer(registers, new DmgVideoRam(), new DmgOam());
    const timing = new DmgPpuTiming(registers, interrupts, renderer);
    registers.write8(R.LCDC, 0x80);
    timing.step(251);
    expect(registers.mode).toBe(3);
    timing.step(1);
    expect(registers.mode).toBe(0);
    expect(timing.currentDot).toBe(252);
  });

  it("extends Mode 3 by the estimated sprite fetch penalty", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);
    registers.write8(R.LCDC, 0x93);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 13); // six-dot fetch penalty at SCX=0

    const backgroundDots = new DmgBackgroundPixelPipeline(registers, vram).renderLine(0).dots;
    const expectedEnd = 80 + Math.max(172, backgroundDots + renderer.measureSpriteFetchPenalty(0));
    timing.step(expectedEnd - 1);
    expect(registers.mode).toBe(3);
    timing.step(1);
    expect(registers.mode).toBe(0);
    expect(timing.currentDot).toBe(expectedEnd);
  });

  it("streams the first background pixel before Mode 3 ends", () => {
    const registers = new DmgPpuRegisters();
    const interrupts = new DmgInterruptFlags();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
    const timing = new DmgPpuTiming(registers, interrupts, renderer);

    registers.write8(R.LCDC, 0x91);
    registers.write8(R.BGP, 0xe4);
    vram.write8(0x9800, 1);
    vram.write8(0x8010, 0x00);
    vram.write8(0x8011, 0xff);

    timing.step(92);
    expect(renderer.backgroundColorIds[0]).toBe(0);
    timing.step(1);
    expect(renderer.backgroundColorIds[0]).toBe(2);
    expect(registers.mode).toBe(3);
    timing.step(159);
    expect(registers.mode).toBe(0);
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
    expect(ppu.timing.frame).toBe(1);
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
