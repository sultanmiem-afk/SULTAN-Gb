import { describe, expect, it } from "vitest";
import { DmgEmulator } from "../src/system/emulator";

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

  it("exposes framebuffer and cartridge metadata", () => {
    const machine = new DmgEmulator(makeRom([0x00]));
    expect(machine.renderer.framebuffer).toHaveLength(160 * 144);
    expect(machine.cartridge.header.mapper).toBe("ROM_ONLY");
  });
});
