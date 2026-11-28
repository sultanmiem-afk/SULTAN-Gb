import { describe, expect, it } from "vitest";
import { DmgCpu } from "../src/cpu/cpu";
import type { MemoryBus } from "../src/memory/memory-bus";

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
    expect(cpu.step()).toBe(12);
    expect(cpu.registers.pc).toBe(0x104);
    expect(cpu.step()).toBe(4);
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
  it("advances attached hardware by returned T-cycles", () => {
    const ticks: number[] = [];
    const memory = new Uint8Array(0x10000); memory[0x100] = 0;
    const cpu = new DmgCpu({ read8: a => memory[a], write8: (a,v) => { memory[a] = v; } }, { advanceHardware: c => ticks.push(c) });
    cpu.reset(true);
    cpu.step();
    expect(ticks).toEqual([4]);
  });
});
