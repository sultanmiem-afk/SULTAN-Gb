import { describe, expect, it } from "vitest";
import { DmgOam } from "../src/memory/oam";
import { DmgVideoRam } from "../src/memory/video-ram";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "../src/ppu/registers";
import { DmgPpuScanlineRenderer } from "../src/ppu/scanline-renderer";

function setup() {
  const registers = new DmgPpuRegisters();
  const vram = new DmgVideoRam();
  const oam = new DmgOam();
  const renderer = new DmgPpuScanlineRenderer(registers, vram, oam);
  registers.write8(R.LCDC, 0x91); // LCD, BG, unsigned tile data
  registers.write8(R.BGP, 0xe4); // identity palette
  registers.write8(R.OBP0, 0xe4);
  registers.write8(R.OBP1, 0xe4);
  return { registers, vram, oam, renderer };
}

function setSolidTile(vram: DmgVideoRam, tile: number, colorId: number) {
  const low = (colorId & 1) !== 0 ? 0xff : 0x00;
  const high = (colorId & 2) !== 0 ? 0xff : 0x00;
  for (let row = 0; row < 8; row += 1) {
    vram.write8(0x8000 + tile * 16 + row * 2, low);
    vram.write8(0x8001 + tile * 16 + row * 2, high);
  }
}

describe("DmgPpuScanlineRenderer", () => {
  it("renders background tile pixels and maps them through BGP", () => {
    const { vram, renderer } = setup();
    setSolidTile(vram, 1, 2);
    vram.write8(0x9800, 1);
    renderer.renderScanline(0);
    expect([...renderer.backgroundColorIds.slice(0, 8)]).toEqual(Array(8).fill(2));
    expect([...renderer.framebuffer.slice(0, 8)]).toEqual(Array(8).fill(2));
  });

  it("applies SCX and SCY scrolling across tile boundaries", () => {
    const { registers, vram, renderer } = setup();
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 3);
    vram.write8(0x9800, 1);
    vram.write8(0x9801, 2);
    registers.write8(R.SCX, 7);
    renderer.renderScanline(0);
    expect(renderer.backgroundColorIds[0]).toBe(1);
    expect(renderer.backgroundColorIds[1]).toBe(3);
  });

  it("renders the window at WX-7 using its independent line coordinate", () => {
    const { registers, vram, renderer } = setup();
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 3);
    vram.write8(0x9800, 1);
    vram.write8(0x9c00, 2);
    registers.write8(R.LCDC, 0xf1); // window enabled, map 1, unsigned tile data
    registers.write8(R.WY, 0);
    registers.write8(R.WX, 7);
    renderer.renderScanline(0, 0);
    expect(renderer.backgroundColorIds[0]).toBe(3);
  });

  it("renders an opaque sprite with OBP0", () => {
    const { registers, vram, oam, renderer } = setup();
    setSolidTile(vram, 1, 2);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 1);
    oam.write8(0xfe03, 0);
    registers.write8(R.LCDC, 0x93);
    renderer.renderScanline(0);
    expect(renderer.framebuffer[0]).toBe(2);
  });

  it("honors sprite-behind-background priority", () => {
    const { vram, oam, renderer } = setup();
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 2);
    vram.write8(0x9800, 1);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 2);
    oam.write8(0xfe03, 0x80);
    renderer.renderScanline(0);
    expect(renderer.framebuffer[0]).toBe(1);
  });

  it("pauses BG FIFO output for each visible sprite fetch slot", () => {
    const { registers, oam, renderer } = setup();
    registers.write8(R.LCDC, 0x93);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 13);
    expect(renderer.measureSpriteFetchPenalty(0)).toBe(6);
    renderer.beginScanline(0, 0);
    let completedAt = 0;
    for (let dot = 1; dot <= 200; dot += 1) {
      if (renderer.stepScanlineDot()) { completedAt = dot; break; }
    }
    expect(completedAt).toBe(178);
  });

  it("estimates sprite fetch penalty from X alignment and selected OAM entries", () => {
    const { registers, oam, renderer } = setup();
    registers.write8(R.LCDC, 0x93);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 13); // screen X=5 => six-dot fetch penalty
    expect(renderer.measureSpriteFetchPenalty(0)).toBe(6);
    registers.write8(R.SCX, 4);
    expect(renderer.measureSpriteFetchPenalty(0)).toBe(10);
  });

  it("does not charge sprite fetch time when OBJ is disabled or X is invisible", () => {
    const { registers, oam, renderer } = setup();
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 13);
    expect(renderer.measureSpriteFetchPenalty(0)).toBe(0);
    registers.write8(R.LCDC, 0x93);
    oam.write8(0xfe01, 0);
    expect(renderer.measureSpriteFetchPenalty(0)).toBe(0);
    oam.write8(0xfe01, 168);
    expect(renderer.measureSpriteFetchPenalty(0)).toBe(0);
  });

  it("composes sprite pixels in the live dot-stepped pipeline", () => {
    const { registers, vram, oam, renderer } = setup();
    setSolidTile(vram, 1, 2);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 1);
    registers.write8(R.LCDC, 0x93);

    renderer.beginScanline(0, 0);
    let guard = 0;
    while (!renderer.stepScanlineDot() && guard < 1000) guard += 1;
    expect(guard).toBeLessThan(1000);
    expect(renderer.backgroundColorIds[0]).toBe(0);
    expect(renderer.framebuffer[0]).toBe(2);
    renderer.finishScanline();
  });

  it("uses the DMG sprite X flip in streamed pixel composition", () => {
    const { registers, vram, oam, renderer } = setup();
    // Pixel 0 is color 1; the remaining pixels are transparent.
    vram.write8(0x8010, 0x80);
    vram.write8(0x8011, 0x00);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 1);
    oam.write8(0xfe03, 0x20);
    registers.write8(R.LCDC, 0x93);

    renderer.beginScanline(0, 0);
    let guard = 0;
    while (!renderer.stepScanlineDot() && guard < 1000) guard += 1;
    expect(renderer.framebuffer[0]).toBe(0);
    expect(renderer.framebuffer[7]).toBe(1);
    renderer.finishScanline();
  });

  it("keeps a lower-priority overlapping sprite hidden behind the top sprite", () => {
    const { registers, vram, oam, renderer } = setup();
    setSolidTile(vram, 1, 1);
    setSolidTile(vram, 2, 2);
    setSolidTile(vram, 3, 3);
    vram.write8(0x9800, 1);
    registers.write8(R.LCDC, 0x93);
    // Same X: OAM entry 0 wins. Its behind-BG flag must still block entry 1.
    for (const [base, tile, flags] of [[0xfe00, 2, 0x80], [0xfe04, 3, 0]]) {
      oam.write8(base, 16);
      oam.write8(base + 1, 8);
      oam.write8(base + 2, tile);
      oam.write8(base + 3, flags);
    }
    renderer.beginScanline(0, 0);
    let guard = 0;
    while (!renderer.stepScanlineDot() && guard < 1000) guard += 1;
    expect(renderer.framebuffer[0]).toBe(1);
    renderer.finishScanline();
  });

  it("limits each scanline to the first ten OAM-selected sprites", () => {
    const { registers, vram, oam, renderer } = setup();
    setSolidTile(vram, 1, 2);
    registers.write8(R.LCDC, 0x93);
    for (let index = 0; index < 11; index += 1) {
      const base = 0xfe00 + index * 4;
      oam.write8(base, 16);
      oam.write8(base + 1, 8);
      oam.write8(base + 2, index === 10 ? 1 : 0);
    }
    renderer.renderScanline(0);
    expect(renderer.framebuffer[0]).toBe(0);
  });

  it("renders 8x16 sprites using an even base tile and the lower tile for row eight", () => {
    const { registers, vram, oam, renderer } = setup();
    vram.write8(0x8020, 0xff);
    vram.write8(0x8021, 0x00);
    vram.write8(0x8030, 0x00);
    vram.write8(0x8031, 0xff);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 3); // bit 0 ignored in 8x16 mode
    registers.write8(R.LCDC, 0x97);
    renderer.renderScanline(0);
    expect(renderer.framebuffer[0]).toBe(1);
    renderer.renderScanline(8);
    expect(renderer.framebuffer[160 * 8]).toBe(2);
  });

  it("streams both halves of an 8x16 sprite from the even base tile", () => {
    const { registers, vram, oam, renderer } = setup();
    vram.write8(0x8020, 0xff);
    vram.write8(0x8021, 0x00);
    vram.write8(0x8030, 0x00);
    vram.write8(0x8031, 0xff);
    oam.write8(0xfe00, 16);
    oam.write8(0xfe01, 8);
    oam.write8(0xfe02, 3);
    registers.write8(R.LCDC, 0x97);

    for (const line of [0, 8]) {
      renderer.beginScanline(line, 0);
      let guard = 0;
      while (!renderer.stepScanlineDot() && guard < 1000) guard += 1;
      expect(guard).toBeLessThan(1000);
      renderer.finishScanline();
    }
    expect(renderer.framebuffer[0]).toBe(1);
    expect(renderer.framebuffer[8 * 160]).toBe(2);
  });

  it("enforces the ten-sprite limit in streamed composition", () => {
    const { registers, vram, oam, renderer } = setup();
    setSolidTile(vram, 1, 2);
    registers.write8(R.LCDC, 0x93);
    for (let index = 0; index < 11; index += 1) {
      const base = 0xfe00 + index * 4;
      oam.write8(base, 16);
      oam.write8(base + 1, 8);
      oam.write8(base + 2, index === 10 ? 1 : 0);
    }
    renderer.beginScanline(0, 0);
    let guard = 0;
    while (!renderer.stepScanlineDot() && guard < 1000) guard += 1;
    expect(renderer.framebuffer[0]).toBe(0);
    renderer.finishScanline();
  });

  it("rejects scanlines outside the visible display", () => {
    const { renderer } = setup();
    expect(() => renderer.renderScanline(-1)).toThrow(RangeError);
    expect(() => renderer.renderScanline(144)).toThrow(RangeError);
  });
});
