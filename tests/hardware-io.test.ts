import { describe, expect, it } from "vitest";
import { createDmgHardwareIo } from "../src/memory/hardware-io";
import { DmgInterruptFlags } from "../src/memory/interrupt-flags";
import { DmgTimer } from "../src/memory/timer";
import { DmgJoypad } from "../src/input/joypad";
import { DmgPpuRegisters } from "../src/ppu/registers";
import { DmgOamDma } from "../src/memory/dma";
import { DmgOam } from "../src/memory/oam";
import { DmgSerialPort } from "../src/memory/serial";

describe("DMG hardware I/O wiring", () => {
  it("routes JOYP, timer, PPU and DMA registers", () => {
    const flags = new DmgInterruptFlags();
    const fallback = { read8: () => 0xff, write8: () => {} };
    const joypad = new DmgJoypad(flags);
    const timer = new DmgTimer(flags);
    const ppu = new DmgPpuRegisters();
    const source = { read8: () => 0x5a };
    const dma = new DmgOamDma(source, new DmgOam());
    const serial = new DmgSerialPort(flags);
    const io = createDmgHardwareIo({ fallback, timer, joypad, ppu, dma, serial });

    io.write8(0xff40, 0x91);
    expect(io.read8(0xff40)).toBe(0x91);
    io.write8(0xff04, 0);
    expect(io.read8(0xff04)).toBe(0);
    io.write8(0xff46, 0xc0);
    expect(io.read8(0xff46)).toBe(0xc0);
    io.write8(0xff00, 0x20);
    expect(io.read8(0xff00) & 0xc0).toBe(0xc0);
    io.write8(0xff01, 0xa5);
    expect(io.read8(0xff01)).toBe(0xa5);
  });
});
