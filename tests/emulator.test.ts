import { describe, expect, it } from "vitest";
import { DmgEmulator } from "../src/system/emulator";
import { InterruptSource } from "../src/memory/interrupt-flags";
import { DmgSerialCable } from "../src/memory/serial-cable";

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

  it("lets OAM DMA read VRAM while the CPU VRAM port is blocked in Mode 3", () => {
    const machine = new DmgEmulator(makeRom([0x00]));
    machine.videoRam.write8(0x8000, 0x5a);
    machine.ppuRegisters.setMode(3);
    expect(machine.memory.read8(0x8000)).toBe(0xff);
    machine.dma.write8(0xff46, 0x80);
    machine.dma.tick(4);
    expect(machine.oam.read8(0xfe00)).toBe(0x5a);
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
    expect(cycles).toBe(262_656);
    expect(machine.cpu.totalTCycles).toBe(262_656);
    expect(machine.ppu.frame).toBe(1);
    expect(machine.ppuRegisters.ly).toBe(144);
    expect(machine.ppuRegisters.mode).toBe(1);
    expect(machine.interrupts.isRequested(InterruptSource.VBlank)).toBe(true);
  });

  it("runs a small game-loop ROM that polls the real joypad matrix", () => {
    const program = [
      0x3e, 0x20,       // LD A,20: select direction buttons.
      0xe0, 0x00,       // LDH (JOYP),A
      0xf0, 0x00,       // loop: LDH A,(JOYP)
      0xe6, 0x01,       // AND right-button bit
      0x20, 0x05,       // JR NZ,loop-end when right is not pressed.
      0x3e, 0x42,       // LD A,42
      0xea, 0x00, 0xc0, // LD (C000),A
      0x18, 0xf3,       // JR loop
    ];
    const machine = new DmgEmulator(makeRom(program));
    machine.stepInstruction();
    machine.stepInstruction();
    machine.joypad.setButton("right", true);
    machine.runInstructions(5);
    expect(machine.memory.read8(0xc000)).toBe(0x42);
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

  it("connects two integrated emulator instances through a serial cable", () => {
    const cable = new DmgSerialCable();
    const left = new DmgEmulator(makeRom([0x00]), true, undefined, cable.endpointA);
    const right = new DmgEmulator(makeRom([0x00]), true, undefined, cable.endpointB);
    cable.attach(left.serial, right.serial);
    left.serial.write8(0xff01, 0x96);
    right.serial.write8(0xff01, 0x3c);
    left.serial.write8(0xff02, 0x81);
    right.serial.write8(0xff02, 0x80);
    left.serial.tick(4096);
    expect(left.serial.read8(0xff01)).toBe(0x3c);
    expect(right.serial.read8(0xff01)).toBe(0x96);
  });

  it("boots through an optional DMG boot ROM and maps FF50", () => {
    const image = new Uint8Array(0x100);
    image[0] = 0x3e;
    image[1] = 0x42;
    const machine = new DmgEmulator(makeRom([0x00]), true, image);
    expect(machine.cpu.registers.pc).toBe(0);
    expect(machine.ppuRegisters.lcdEnabled).toBe(false);
    expect(machine.memory.read8(0x0000)).toBe(0x3e);
    expect(machine.stepInstruction()).toBe(8);
    expect(machine.cpu.registers.a).toBe(0x42);
    machine.memory.write8(0xff50, 1);
    expect(machine.memory.read8(0x0000)).toBe(0x00);
    expect(machine.memory.read8(0xff50)).toBe(0xff);
  });

  it("exposes framebuffer and cartridge metadata", () => {
    const machine = new DmgEmulator(makeRom([0x00]));
    expect(machine.renderer.framebuffer).toHaveLength(160 * 144);
    expect(machine.cartridge.header.mapper).toBe("ROM_ONLY");
    expect(machine.ppuRegisters.lcdc).toBe(0x91);
    expect(machine.ppuRegisters.read8(0xff47)).toBe(0xfc);
  });

  it("executes a cartridge program that writes tile data and produces visible pixels", () => {
    // A tiny homebrew-style ROM program: write tile 0 as color ID 1,
    // then let the real CPU, memory bus and PPU run through a full frame.
    const program = [
      0x21, 0x00, 0x80, // LD HL,8000
      0x06, 0x08,       // LD B,8
      0x3e, 0xff,       // loop: LD A,FF
      0x22,             // LD (HL+),A
      0xaf,             // XOR A
      0x22,             // LD (HL+),A
      0x05,             // DEC B
      0x20, 0xf8,       // JR NZ,loop
      0x18, 0xfe,       // halt in a stable loop
    ];
    const machine = new DmgEmulator(makeRom(program));
    machine.runInstructions(40);
    machine.runFrame();
    expect(machine.renderer.framebuffer[0]).toBe(3);
    expect(machine.renderer.framebuffer[1]).toBe(3);
    expect(machine.ppu.frame).toBe(1);
  });
});
