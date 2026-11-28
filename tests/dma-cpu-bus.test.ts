import { describe, expect, it } from "vitest";
import { DmgDmaCpuBus } from "../src/memory/dma-cpu-bus";
import { DmgOamDma } from "../src/memory/dma";
import type { MemoryBus } from "../src/memory/memory-bus";

describe("CPU bus during OAM DMA", () => {
  it("allows the final HRAM byte but blocks IE and I/O during DMA", () => {
    const memory = new Uint8Array(0x10000);
    const raw: MemoryBus = {
      read8: address => memory[address],
      write8: (address, value) => { memory[address] = value; },
    };
    const dma = new DmgOamDma(raw, { write8: () => {} });
    const cpuBus = new DmgDmaCpuBus(raw, dma);
    memory[0xfffe] = 0x5a;
    memory[0xffff] = 0x12;
    memory[0xff46] = 0x00;
    dma.write8(0xff46, 0xc0);

    expect(cpuBus.read8(0xfffe)).toBe(0x5a);
    expect(cpuBus.read8(0xffff)).toBe(0xff);
    expect(cpuBus.read8(0xff46)).toBe(0xff);
    cpuBus.write8(0xffff, 0x34);
    cpuBus.write8(0xff46, 0x12);
    expect(memory[0xffff]).toBe(0x12);
    expect(memory[0xff46]).toBe(0x00);
  });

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
