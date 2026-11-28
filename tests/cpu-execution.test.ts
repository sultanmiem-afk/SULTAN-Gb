import { describe, expect, it } from "vitest";
import { DmgCpu } from "../src/cpu/cpu";
import type { MemoryBus } from "../src/memory/memory-bus";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";
import { DmgInterruptEnable } from "../src/memory/interrupt-enable";

function setup(program: number[]) {
  const memory = new Uint8Array(0x10000);
  program.forEach((value, index) => memory[0x100 + index] = value);
  const bus: MemoryBus = {
    read8: address => memory[address],
    write8: (address, value) => { memory[address] = value; },
  };
  const cpu = new DmgCpu(bus);
  cpu.reset(true);
  return { cpu, memory };
}

describe("LR35902 CPU execution", () => {
  it("executes immediate loads, arithmetic and register transfer", () => {
    const { cpu } = setup([0x3e,0x0f,0x06,0x01,0x80,0x47]);
    expect(cpu.step()).toBe(8);
    expect(cpu.step()).toBe(8);
    expect(cpu.step()).toBe(4);
    expect(cpu.step()).toBe(4);
    expect(cpu.registers.a).toBe(0x10);
    expect(cpu.registers.b).toBe(0x10);
  });
  it("executes memory loads through HL and increments HL", () => {
    const { cpu, memory } = setup([0x21,0x00,0xc0,0x36,0x42,0x7e]);
    expect(cpu.step()).toBe(12);
    expect(cpu.step()).toBe(12);
    expect(cpu.step()).toBe(8);
    expect(memory[0xc000]).toBe(0x42);
    expect(cpu.registers.a).toBe(0x42);
  });
  it("executes relative conditional branches", () => {
    const { cpu } = setup([0x20,0x02,0x3e,0x44,0x00]);
    cpu.registers.f = 0;
    expect(cpu.step()).toBe(12);
    expect(cpu.registers.pc).toBe(0x104);
    expect(cpu.step()).toBe(4);
  });
  it("executes DAA for addition and subtraction results", () => {
    const { cpu } = setup([0x27,0x27]);
    cpu.registers.a = 0x9a;
    cpu.registers.f = 0x20;
    expect(cpu.step()).toBe(4);
    expect(cpu.registers.a).toBe(0x00);
    expect(cpu.registers.f).toBe(0x90);
    cpu.registers.a = 0x13;
    cpu.registers.f = 0x60;
    expect(cpu.step()).toBe(4);
    expect(cpu.registers.a).toBe(0x0d);
    expect(cpu.registers.f).toBe(0x40);
  });

  it("executes CP without modifying accumulator", () => {
    const { cpu } = setup([0xfe,0x10]);
    cpu.registers.a = 0x10;
    expect(cpu.step()).toBe(8);
    expect(cpu.registers.a).toBe(0x10);
    expect(cpu.registers.f).toBe(0xc0);
  });

  it("sets H/C correctly for signed SP offsets", () => {
    const { cpu } = setup([0xe8,0x08,0xf8,0xff]);
    cpu.registers.sp = 0x00f8;
    expect(cpu.step()).toBe(16);
    expect(cpu.registers.sp).toBe(0x0100);
    expect(cpu.registers.f).toBe(0x30);
    cpu.registers.sp = 0x0001;
    expect(cpu.step()).toBe(12);
    expect(cpu.registers.hl).toBe(0x0000);
    expect(cpu.registers.sp).toBe(0x0001);
    expect(cpu.registers.f).toBe(0x30);
  });

  it("pushes and pops register pairs", () => {
    const { cpu } = setup([0xc5,0xd1]);
    cpu.registers.sp = 0xfffe;
    cpu.registers.bc = 0x1234;
    expect(cpu.step()).toBe(16);
    cpu.registers.de = 0;
    expect(cpu.step()).toBe(12);
    expect(cpu.registers.de).toBe(0x1234);
  });
  it("services the highest-priority enabled interrupt and pushes PC", () => {
    const memory = new Uint8Array(0x10000);
    const flags = new DmgInterruptFlags();
    const enable = new DmgInterruptEnable();
    flags.request(InterruptSource.Timer);
    flags.request(InterruptSource.VBlank);
    enable.enable(InterruptSource.Timer);
    enable.enable(InterruptSource.VBlank);
    const bus: MemoryBus = { read8: a => memory[a], write8: (a,v) => { memory[a] = v; } };
    const cpu = new DmgCpu(bus, { interruptFlags: flags, interruptEnable: enable });
    cpu.reset(true); cpu.ime = true;
    expect(cpu.step()).toBe(20);
    expect(cpu.registers.pc).toBe(0x40);
    expect(cpu.registers.sp).toBe(0xfffc);
    expect(memory[0xfffc]).toBe(0x00);
    expect(memory[0xfffd]).toBe(0x01);
    expect(flags.isRequested(InterruptSource.VBlank)).toBe(false);
    expect(flags.isRequested(InterruptSource.Timer)).toBe(true);
  });

  it("wakes HALT when an enabled interrupt is pending even if IME is off", () => {
    const flags = new DmgInterruptFlags(); const enable = new DmgInterruptEnable();
    const memory = new Uint8Array(0x10000); memory[0x100] = 0x76; memory[0x101] = 0x00;
    const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } }, { interruptFlags: flags, interruptEnable: enable });
    cpu.reset(true);
    expect(cpu.step()).toBe(4); expect(cpu.halted).toBe(true);
    flags.request(InterruptSource.Joypad); enable.enable(InterruptSource.Joypad);
    expect(cpu.step()).toBe(4); expect(cpu.halted).toBe(false);
    expect(cpu.registers.pc).toBe(0x102);
  });

  it("applies the HALT bug by suppressing one opcode-fetch PC increment", () => {
    const flags = new DmgInterruptFlags(); const enable = new DmgInterruptEnable();
    flags.request(InterruptSource.Joypad); enable.enable(InterruptSource.Joypad);
    const memory = new Uint8Array(0x10000); memory[0x100] = 0x76; memory[0x101] = 0x3e; memory[0x102] = 0x55;
    const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } }, { interruptFlags: flags, interruptEnable: enable });
    cpu.reset(true);
    cpu.step();
    expect(cpu.halted).toBe(false);
    cpu.step();
    expect(cpu.registers.a).toBe(0x3e);
    expect(cpu.registers.pc).toBe(0x102);
  });

  it("decodes every documented primary opcode without missing handlers", () => {
    const illegal = new Set([0xd3,0xdb,0xdd,0xe3,0xe4,0xeb,0xec,0xed,0xf4,0xfc,0xfd]);
    for (let opcode = 0; opcode < 256; opcode += 1) {
      if (illegal.has(opcode)) continue;
      const memory = new Uint8Array(0x10000);
      memory[0x100] = opcode; memory[0x101] = 0; memory[0x102] = 0;
      const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } });
      cpu.reset(true);
      expect(() => cpu.step(), "opcode " + opcode.toString(16)).not.toThrow();
    }
  });

  it("decodes all 256 CB-prefixed operations", () => {
    for (let opcode = 0; opcode < 256; opcode += 1) {
      const memory = new Uint8Array(0x10000);
      memory[0x100] = 0xcb; memory[0x101] = opcode;
      const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } });
      cpu.reset(true);
      expect(() => cpu.step(), "CB opcode " + opcode.toString(16)).not.toThrow();
    }
  });

  it("throws for documented illegal primary opcodes", () => {
    for (const opcode of [0xd3,0xdb,0xdd,0xe3,0xe4,0xeb,0xec,0xed,0xf4,0xfc,0xfd]) {
      const memory = new Uint8Array(0x10000); memory[0x100] = opcode;
      const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } });
      cpu.reset(true);
      expect(() => cpu.step()).toThrow(/Illegal LR35902 opcode/);
    }
  });

  it("advances attached hardware once per four-T-cycle machine cycle", () => {
    const ticks: number[] = [];
    const { cpu } = setup([0x3e,0x42]);
    const clocked = new DmgCpu(
      { read8: address => address === 0x100 ? 0x3e : address === 0x101 ? 0x42 : 0, write8: () => {} },
      { advanceHardware: cycles => ticks.push(cycles) },
    );
    clocked.reset(true);
    expect(clocked.step()).toBe(8);
    expect(ticks).toEqual([4, 4]);
    expect(cpu.registers.pc).toBe(0x100);
  });

  it("advances attached hardware by returned T-cycles", () => {
    const ticks: number[] = [];
    const memory = new Uint8Array(0x10000); memory[0x100] = 0;
    const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } }, { advanceHardware: c => ticks.push(c) });
    cpu.reset(true);
    cpu.step();
    expect(ticks).toEqual([4]);
  });
});
