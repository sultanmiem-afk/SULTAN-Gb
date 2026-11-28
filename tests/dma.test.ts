import { describe, expect, it, vi } from "vitest";
import { DmgOamDma } from "../src/memory/dma";
import { DmgOam } from "../src/memory/oam";

describe("DMG OAM DMA", () => {
  it("copies 160 bytes at one byte per four T-cycles", () => {
    const source = { read8: vi.fn((address: number) => address & 0xff) };
    const oam = new DmgOam();
    const dma = new DmgOamDma(source, oam);
    dma.write8(0xff46, 0xc0);
    expect(dma.isActive).toBe(true);
    dma.tick(4 * 159);
    expect(dma.bytesTransferred).toBe(159);
    expect(oam.read8(0xfe9e)).toBe(0x9e);
    expect(dma.isActive).toBe(true);
    dma.tick(4);
    expect(dma.bytesTransferred).toBe(160);
    expect(oam.read8(0xfe9f)).toBe(0x9f);
    expect(dma.isActive).toBe(false);
  });

  it("preserves partial byte timing across tick calls", () => {
    const source = { read8: vi.fn(() => 0x5a) };
    const dma = new DmgOamDma(source, new DmgOam());
    dma.write8(0xff46, 0x12);
    dma.tick(3);
    expect(source.read8).not.toHaveBeenCalled();
    dma.tick(1);
    expect(source.read8).toHaveBeenCalledTimes(1);
  });

  it("restarts transfer when FF46 is written again and validates inputs", () => {
    const dma = new DmgOamDma({ read8: () => 0 }, new DmgOam());
    dma.write8(0xff46, 0xc0);
    dma.tick(8);
    dma.write8(0xff46, 0xd0);
    expect(dma.bytesTransferred).toBe(0);
    expect(dma.read8(0xff46)).toBe(0xd0);
    expect(() => dma.tick(-1)).toThrow(RangeError);
    expect(() => dma.write8(0xff46, 256)).toThrow(RangeError);
  });
});
