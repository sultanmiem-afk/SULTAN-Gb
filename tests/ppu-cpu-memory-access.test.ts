import { describe, expect, it } from "vitest";
import { DmgOam } from "../src/memory/oam";
import { DmgVideoRam } from "../src/memory/video-ram";
import { DmgPpuRegisters } from "../src/ppu/registers";
import { DmgCpuOamAccess, DmgCpuVideoRamAccess } from "../src/ppu/cpu-memory-access";

describe("CPU PPU memory access restrictions", () => {
  it("blocks CPU VRAM reads and writes only during Mode 3", () => {
    const registers = new DmgPpuRegisters();
    const rawVram = new DmgVideoRam();
    const cpuVram = new DmgCpuVideoRamAccess(registers, rawVram);
    rawVram.write8(0x8000, 0x42);

    expect(cpuVram.read8(0x8000)).toBe(0x42);
    registers.write8(0xff40, 0x80);
    registers.setMode(2);
    expect(cpuVram.read8(0x8000)).toBe(0x42);
    registers.setMode(3);
    expect(cpuVram.read8(0x8000)).toBe(0xff);
    cpuVram.write8(0x8000, 0x99);
    expect(rawVram.read8(0x8000)).toBe(0x42);
    registers.setMode(0);
    expect(cpuVram.read8(0x8000)).toBe(0x42);
    cpuVram.write8(0x8000, 0x77);
    expect(rawVram.read8(0x8000)).toBe(0x77);
  });

  it("blocks CPU OAM reads and writes during Modes 2 and 3", () => {
    const registers = new DmgPpuRegisters();
    const rawOam = new DmgOam();
    const cpuOam = new DmgCpuOamAccess(registers, rawOam);
    rawOam.write8(0xfe00, 0x12);

    expect(cpuOam.read8(0xfe00)).toBe(0x12);
    registers.write8(0xff40, 0x80);
    registers.setMode(2);
    expect(cpuOam.read8(0xfe00)).toBe(0xff);
    cpuOam.write8(0xfe00, 0x34);
    expect(rawOam.read8(0xfe00)).toBe(0x12);
    registers.setMode(3);
    expect(cpuOam.read8(0xfe00)).toBe(0xff);
    registers.setMode(0);
    expect(cpuOam.read8(0xfe00)).toBe(0x12);
  });

  it("allows CPU access to VRAM and OAM while LCD is disabled", () => {
    const registers = new DmgPpuRegisters();
    const vram = new DmgVideoRam();
    const oam = new DmgOam();
    const cpuVram = new DmgCpuVideoRamAccess(registers, vram);
    const cpuOam = new DmgCpuOamAccess(registers, oam);
    registers.setMode(3);

    cpuVram.write8(0x8000, 0x55);
    cpuOam.write8(0xfe00, 0x66);
    expect(cpuVram.read8(0x8000)).toBe(0x55);
    expect(cpuOam.read8(0xfe00)).toBe(0x66);
  });

  it("validates addresses and bytes even when access would be blocked", () => {
    const registers = new DmgPpuRegisters();
    const cpuVram = new DmgCpuVideoRamAccess(registers, new DmgVideoRam());
    const cpuOam = new DmgCpuOamAccess(registers, new DmgOam());
    registers.write8(0xff40, 0x80);
    registers.setMode(3);

    expect(() => cpuVram.read8(0x7fff)).toThrow(RangeError);
    expect(() => cpuOam.write8(0xfe00, 256)).toThrow(RangeError);
    expect(() => cpuOam.read8(0xfea0)).toThrow(RangeError);
  });
});
