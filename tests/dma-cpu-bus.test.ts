import { describe, expect, it } from "vitest";
import { DmgDmaCpuBus } from "../src/memory/dma-cpu-bus";
import { DmgOamDma } from "../src/memory/dma";
import type { MemoryBus } from "../src/memory/memory-bus";

describe("CPU bus during OAM DMA", () => {
  it("restricts CPU to HRAM until the transfer completes", () => {
    const memory = new Uint8Array(0x10000);
    const raw: MemoryBus = { read8: a => memory[a], write8: (a,v) => { memory[a] = v; } };
    const dma = new DmgOamDma(raw, { write8: () => {} });
    const cpuBus = new DmgDmaCpuBus(raw, dma);
    memory[0xc000] = 0x12; memory[0xff80] = 0x34;
    dma.write8(0xff46, 0xc0);
    expect(cpuBus.read8(0xc000)).toBe(0xff);
    expect(cpuBus.read8(0xff80)).toBe(0x34);
    cpuBus.write8(0xc000, 0x56);
    cpuBus.write8(0xff80, 0x78);
    expect(memory[0xc000]).toBe(0x12);
    expect(memory[0xff80]).toBe(0x78);
    dma.tick(640);
    expect(cpuBus.read8(0xc000)).toBe(0x12);
  });
});
