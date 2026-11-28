import { describe, expect, it } from "vitest";
import { DmgEmulator } from "../src/system/emulator";
import { InterruptSource } from "../src/memory/interrupt-flags";

function makeRom(program: number[]): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom[0x147] = 0x00; rom[0x148] = 0x00; rom[0x149] = 0x00;
  program.forEach((value, index) => { rom[0x100 + index] = value; });
  return rom;
}

describe("integrated DMG emulator", () => {
  it("connects CPU, cartridge, memory, timer, PPU and APU clocks", () => {
    const machine = new DmgEmulator(makeRom([0x3e,0x42,0xea,0x00,0xc0,0x00]));
    expect(machine.stepInstruction()).toBe(8);
    expect(machine.stepInstruction()).toBe(16);
    expect(machine.memory.read8(0xc000)).toBe(0x42);
    expect(machine.stepInstruction()).toBe(4);
    expect(machine.cpu.totalTCycles).toBe(28);
  });

  it("advances the serial port from CPU T-cycles", () => {
    const machine = new DmgEmulator(makeRom(Array(1024).fill(0x00)));
    machine.serial.write8(0xff01, 0xa5);
    machine.serial.write8(0xff02, 0x81);
    machine.runInstructions(1024);
    expect(machine.serial.isTransferring).toBe(false);
    expect(machine.interrupts.isRequested(InterruptSource.Serial)).toBe(true);
  });

  it("runs a complete visible frame to the VBlank boundary", () => {
    const machine = new DmgEmulator(makeRom(Array(0x100).fill(0x00)));
    const cycles = machine.runFrame();
    expect(cycles).toBeGreaterThan(0);
    expect(machine.ppu.frame).toBe(1);
    expect(machine.ppuRegisters.ly).toBe(144);
    expect(machine.ppuRegisters.mode).toBe(1);
    expect(machine.interrupts.isRequested(InterruptSource.VBlank)).toBe(true);
  });

  it("freezes peripheral clocks in STOP and resumes on a selected joypad edge", () => {
    const machine = new DmgEmulator(makeRom([0x10, 0x00, 0x00]));
    expect(machine.stepInstruction()).toBe(4);
    const stoppedCycles = machine.cpu.totalTCycles;
    const stoppedDot = machine.ppu.currentDot;

    expect(machine.stepInstruction()).toBe(0);
    expect(machine.cpu.totalTCycles).toBe(stoppedCycles);
    expect(machine.ppu.currentDot).toBe(stoppedDot);

    machine.memory.write8(0xff00, 0x10); // Select action buttons.
    machine.joypad.setButton("start", true);
    expect(machine.stepInstruction()).toBe(4);
    expect(machine.cpu.totalTCycles).toBe(stoppedCycles + 4);
    expect(machine.ppu.currentDot).toBe(stoppedDot + 1);
  });

  it("rejects frame stepping when LCD is disabled", () => {
    const machine = new DmgEmulator(makeRom([0x00]), false);
    expect(() => machine.runFrame()).toThrow(/LCD is disabled/);
  });

  it("exposes framebuffer and cartridge metadata", () => {
    const machine = new DmgEmulator(makeRom([0x00]));
    expect(machine.renderer.framebuffer).toHaveLength(160 * 144);
    expect(machine.cartridge.header.mapper).toBe("ROM_ONLY");
    expect(machine.ppuRegisters.lcdc).toBe(0x91);
    expect(machine.ppuRegisters.read8(0xff47)).toBe(0xfc);
  });
});
