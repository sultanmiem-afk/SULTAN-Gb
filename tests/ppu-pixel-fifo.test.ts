import { describe, expect, it } from "vitest";
import { DmgPixelFifo } from "../src/ppu/pixel-fifo";

describe("DmgPixelFifo", () => {
  it("starts empty and returns undefined when popped", () => {
    const fifo = new DmgPixelFifo();
    expect(fifo.empty).toBe(true);
    expect(fifo.size).toBe(0);
    expect(fifo.pop()).toBeUndefined();
  });

  it("decodes tile bitplanes from left to right", () => {
    const fifo = new DmgPixelFifo();
    fifo.pushTileRow(0b10101010, 0b11001100);
    expect(Array.from({ length: 8 }, () => fifo.pop())).toEqual([3, 2, 1, 0, 3, 2, 1, 0]);
    expect(fifo.empty).toBe(true);
  });

  it("preserves FIFO order across individual and tile-row pushes", () => {
    const fifo = new DmgPixelFifo();
    fifo.push(2);
    fifo.pushTileRow(0xff, 0x00);
    expect(fifo.pop()).toBe(2);
    expect(Array.from({ length: 8 }, () => fifo.pop())).toEqual(Array(8).fill(1));
  });

  it("discards only available pixels and reports the count", () => {
    const fifo = new DmgPixelFifo();
    fifo.pushTileRow(0xff, 0x00);
    expect(fifo.discard(3)).toBe(3);
    expect(fifo.size).toBe(5);
    expect(fifo.discard(20)).toBe(5);
    expect(fifo.empty).toBe(true);
  });

  it("compacts consumed storage without changing pixel order", () => {
    const fifo = new DmgPixelFifo();
    for (let i = 0; i < 40; i += 1) fifo.push(i & 3);
    for (let i = 0; i < 24; i += 1) expect(fifo.pop()).toBe(i & 3);
    for (let i = 40; i < 64; i += 1) fifo.push(i & 3);
    for (let i = 24; i < 64; i += 1) expect(fifo.pop()).toBe(i & 3);
    expect(fifo.empty).toBe(true);
  });

  it("rejects invalid color IDs, bytes, and discard counts", () => {
    const fifo = new DmgPixelFifo();
    expect(() => fifo.push(4)).toThrow(RangeError);
    expect(() => fifo.pushTileRow(-1, 0)).toThrow(RangeError);
    expect(() => fifo.pushTileRow(0, 256)).toThrow(RangeError);
    expect(() => fifo.discard(-1)).toThrow(RangeError);
  });
});
