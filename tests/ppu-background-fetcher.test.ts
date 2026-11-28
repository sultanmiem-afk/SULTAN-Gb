import { describe, expect, it } from "vitest";
import { DmgVideoRam } from "../src/memory/video-ram";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "../src/ppu/registers";
import { DmgPixelFifo } from "../src/ppu/pixel-fifo";
import { DmgBackgroundFetcher } from "../src/ppu/background-fetcher";

function setup() {
  const registers = new DmgPpuRegisters();
  const vram = new DmgVideoRam();
  const fifo = new DmgPixelFifo();
  registers.write8(R.LCDC, 0x91); // BG enabled, unsigned tile data
  registers.write8(R.BGP, 0xe4);
  return { registers, vram, fifo, fetcher: new DmgBackgroundFetcher(registers, vram, fifo) };
}

describe("DmgBackgroundFetcher", () => {
  it("fetches a tile map entry and both bitplanes over two-dot stages", () => {
    const { vram, fifo, fetcher } = setup();
    vram.write8(0x9800, 1);
    vram.write8(0x8010, 0b10101010);
    vram.write8(0x8011, 0b11001100);

    for (let dot = 0; dot < 8; dot += 1) {
      expect(fetcher.stepDot()).toBe(false);
    }
    expect(fetcher.currentStage).toBe("push");
    expect(fifo.size).toBe(0);
    expect(fetcher.stepDot()).toBe(true);
    expect(fifo.size).toBe(8);
    expect(Array.from({ length: 8 }, () => fifo.pop())).toEqual([3, 2, 1, 0, 3, 2, 1, 0]);
  });

  it("waits at push while more than eight pixels remain in the FIFO", () => {
    const { vram, fifo, fetcher } = setup();
    vram.write8(0x9800, 0);
    for (let i = 0; i < 16; i += 1) fifo.push(i & 3);

    for (let dot = 0; dot < 6; dot += 1) fetcher.stepDot();
    expect(fetcher.currentStage).toBe("push");
    expect(fetcher.stepDot()).toBe(false);
    expect(fifo.size).toBe(16);

    fifo.discard(8);
    expect(fetcher.stepDot()).toBe(true);
    expect(fifo.size).toBe(16);
  });

  it("uses SCX tile offset, SCY row, and wraps tile-map X", () => {
    const { registers, vram, fifo, fetcher } = setup();
    registers.write8(R.SCX, 0xff);
    registers.write8(R.SCY, 9);
    registers.write8(R.LY, 1); // LY is read-only; the timing unit owns it.
    // Set the internal line through the public PPU timing interface in integration tests.
    fetcher.reset(248);
    vram.write8(0x9800 + 32 + 31, 1);
    vram.write8(0x8012, 0xff); // tile 1, row 1, low plane
    for (let dot = 0; dot < 9; dot += 1) fetcher.stepDot();
    expect(fifo.size).toBe(8);
    expect(fetcher.fetchedTileX).toBe(0);
  });

  it("uses the independent window line counter instead of LY", () => {
    const { registers, vram, fifo, fetcher } = setup();
    registers.write8(R.LCDC, 0xb1); // window enabled, map 0, unsigned tile data
    vram.write8(0x9800 + 32, 1); // window row 1, tile column 0
    vram.write8(0x8012, 0xff); // tile 1, row 1, low plane
    fetcher.reset(0, true, 9);
    for (let dot = 0; dot < 7; dot += 1) fetcher.stepDot();
    expect(Array.from({ length: 8 }, () => fifo.pop())).toEqual(Array(8).fill(1));
  });

  it("supports signed tile addressing", () => {
    const { registers, vram, fifo, fetcher } = setup();
    registers.write8(R.LCDC, 0x81); // signed tile indexing
    vram.write8(0x9800, 0xff); // -1 => 0x8ff0
    vram.write8(0x8ff0, 0xff);
    for (let dot = 0; dot < 7; dot += 1) fetcher.stepDot();
    expect(Array.from({ length: 8 }, () => fifo.pop())).toEqual(Array(8).fill(1));
  });

  it("validates reset coordinates", () => {
    const { fetcher } = setup();
    expect(() => fetcher.reset(-1)).toThrow(RangeError);
    expect(() => fetcher.reset(256)).toThrow(RangeError);
  });
});
