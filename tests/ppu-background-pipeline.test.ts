import { describe, expect, it } from "vitest";
import { DmgVideoRam } from "../src/memory/video-ram";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "../src/ppu/registers";
import { DmgBackgroundPixelPipeline } from "../src/ppu/background-pipeline";

function setup() {
  const registers = new DmgPpuRegisters();
  const vram = new DmgVideoRam();
  registers.write8(R.LCDC, 0x91);
  registers.write8(R.BGP, 0xe4);
  return { registers, vram, pipeline: new DmgBackgroundPixelPipeline(registers, vram) };
}

function setSolidTile(vram: DmgVideoRam, tile: number, colorId: number) {
  const low = (colorId & 1) ? 0xff : 0;
  const high = (colorId & 2) ? 0xff : 0;
  for (let row = 0; row < 8; row += 1) {
    vram.write8(0x8000 + tile * 16 + row * 2, low);
    vram.write8(0x8001 + tile * 16 + row * 2, high);
  }
}

describe("DmgBackgroundPixelPipeline", () => {
  it("emits 160 background color IDs through the fetcher and FIFO", () => {
    const { vram, pipeline } = setup();
    setSolidTile(vram, 1, 2);
    for (let tile = 0; tile < 32; tile += 1) vram.write8(0x9800 + tile, 1);
    const result = pipeline.renderLine(0);
    expect(result.colorIds).toHaveLength(160);
    expect([...result.colorIds]).toEqual(Array(160).fill(2));
    expect(result.dots).toBeGreaterThanOrEqual(160);
  });

  it("discards SCX fine-scroll pixels before the visible output", () => {
    const { registers, vram, pipeline } = setup();
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 3);
    vram.write8(0x9800, 1);
    vram.write8(0x9801, 2);
    registers.write8(R.SCX, 7);
    const result = pipeline.renderLine(0);
    expect(result.colorIds[0]).toBe(1);
    expect(result.colorIds[1]).toBe(3);
  });

  it("switches to the window map and uses the internal window line", () => {
    const { registers, vram, pipeline } = setup();
    registers.write8(R.LCDC, 0xb1);
    registers.write8(R.WY, 0);
    registers.write8(R.WX, 7);
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 3);
    vram.write8(0x9800, 1);
    vram.write8(0x9800 + 32, 2);
    const result = pipeline.renderLine(1, 8);
    expect(result.colorIds[0]).toBe(3);
  });

  it("clips a window beginning before screen X zero", () => {
    const { registers, vram, pipeline } = setup();
    registers.write8(R.LCDC, 0xb1);
    registers.write8(R.WY, 0);
    registers.write8(R.WX, 0);
    setSolidTile(vram, 1, 1);
    vram.write8(0x9800, 1);
    const result = pipeline.renderLine(0, 0);
    expect(result.colorIds[0]).toBe(1);
  });

  it("draws the final window pixel when WX is 166 and disables it at WX 167", () => {
    const { registers, vram, pipeline } = setup();
    registers.write8(R.LCDC, 0xf1);
    registers.write8(R.WY, 0);
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 3);
    for (let tile = 0; tile < 20; tile += 1) vram.write8(0x9800 + tile, 1);
    vram.write8(0x9c00, 2);

    registers.write8(R.WX, 166);
    const edge = pipeline.renderLine(0, 0);
    expect(edge.colorIds[158]).toBe(1);
    expect(edge.colorIds[159]).toBe(3);

    registers.write8(R.WX, 167);
    const offscreen = pipeline.renderLine(0, 0);
    expect([...offscreen.colorIds]).toEqual(Array(160).fill(1));
  });

  it("adds six dots when the window fetcher restarts", () => {
    const { registers, pipeline } = setup();
    const background = pipeline.renderLine(0);
    registers.write8(R.LCDC, 0xb1);
    registers.write8(R.WY, 0);
    registers.write8(R.WX, 7);
    const window = pipeline.renderLine(0, 0);
    expect(window.dots - background.dots).toBe(6);
  });

  it("keeps the background blank when LCDC disables BG/window", () => {
    const { registers, pipeline } = setup();
    registers.write8(R.LCDC, 0x90);
    const result = pipeline.renderLine(0);
    expect([...result.colorIds]).toEqual(Array(160).fill(0));
    expect(result.dots).toBe(0);
  });

  it("keeps packed real-time pixels identical to the object API", () => {
    const a = setup();
    const b = setup();
    setSolidTile(a.vram, 1, 2);
    setSolidTile(b.vram, 1, 2);
    for (let tile = 0; tile < 32; tile += 1) {
      a.vram.write8(0x9800 + tile, 1);
      b.vram.write8(0x9800 + tile, 1);
    }
    a.pipeline.beginLine(0);
    b.pipeline.beginLine(0);
    const objectPixels: number[] = [];
    const packedPixels: number[] = [];
    while (!a.pipeline.complete || !b.pipeline.complete) {
      const objectPixel = a.pipeline.stepDot();
      if (objectPixel) objectPixels.push((objectPixel.x << 2) | objectPixel.colorId);
      const packedPixel = b.pipeline.stepDotPacked();
      if (packedPixel >= 0) packedPixels.push(packedPixel);
    }
    expect(packedPixels).toEqual(objectPixels);
  });

  it("rejects invalid line coordinates", () => {
    const { pipeline } = setup();
    expect(() => pipeline.renderLine(144)).toThrow(RangeError);
  });
});
