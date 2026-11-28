import { describe, expect, it } from "vitest";
import { DmgCpu } from "../src/cpu/cpu";
import { DmgInterruptEnable } from "../src/memory/interrupt-enable";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";
import type { MemoryBus } from "../src/memory/memory-bus";

function setup(program: number[]) {
  const memory = new Uint8Array(0x10000);
  program.forEach((value, index) => { memory[0x100 + index] = value; });
  const bus: MemoryBus = {
    read8: address => memory[address],
    write8: (address, value) => { memory[address] = value; },
  };
  const flags = new DmgInterruptFlags();
  const enable = new DmgInterruptEnable();
  const cpu = new DmgCpu(bus, { interruptFlags: flags, interruptEnable: enable });
  cpu.reset(true);
  return { cpu, memory, flags, enable };
}

describe("LR35902 interrupt, HALT and STOP behavior", () => {
  it("services the highest-priority enabled interrupt and pushes PC", () => {
    const { cpu, memory, flags, enable } = setup([0x00]);
    cpu.registers.sp = 0xfffe;
    cpu.ime = true;
    enable.write8(0xffff, 0x1f);
    flags.request(InterruptSource.VBlank);
    flags.request(InterruptSource.Timer);

    expect(cpu.step()).toBe(20);
    expect(cpu.registers.pc).toBe(0x40);
    expect(cpu.registers.sp).toBe(0xfffc);
    expect(memory[0xfffc]).toBe(0x00);
    expect(memory[0xfffd]).toBe(0x01);
    expect(flags.isRequested(InterruptSource.VBlank)).toBe(false);
    expect(flags.isRequested(InterruptSource.Timer)).toBe(true);
    expect(cpu.ime).toBe(false);
  });

  it("enables IME only after the instruction following EI", () => {
    const { cpu, flags, enable } = setup([0xfb, 0x00, 0x00]);
    enable.write8(0xffff, 1);
    flags.request(InterruptSource.VBlank);

    expect(cpu.step()).toBe(4);
    expect(cpu.ime).toBe(false);
    expect(cpu.step()).toBe(4);
    expect(cpu.ime).toBe(true);
    expect(cpu.step()).toBe(20);
    expect(cpu.registers.pc).toBe(0x40);
  });

  it("preserves the first EI delay across consecutive EI instructions", () => {
    const { cpu, flags, enable } = setup([0xfb, 0xfb, 0x00]);
    enable.write8(0xffff, 1);
    flags.request(InterruptSource.VBlank);

    expect(cpu.step()).toBe(4);
    expect(cpu.ime).toBe(false);
    expect(cpu.step()).toBe(4);
    expect(cpu.ime).toBe(true);
    expect(cpu.step()).toBe(20);
    expect(cpu.registers.pc).toBe(0x40);
  });

  it("implements the HALT bug when IME is off and an interrupt is pending", () => {
    const { cpu, flags, enable } = setup([0x76, 0x3e, 0x42]);
    enable.write8(0xffff, 1);
    flags.request(InterruptSource.VBlank);

    expect(cpu.step()).toBe(4);
    expect(cpu.halted).toBe(false);
    expect(cpu.step()).toBe(8);
    expect(cpu.registers.a).toBe(0x3e);
    expect(cpu.registers.pc).toBe(0x102);
  });

  it("wakes from HALT when an enabled interrupt becomes pending", () => {
    const { cpu, flags, enable } = setup([0x76, 0x00]);
    enable.write8(0xffff, 1);
    expect(cpu.step()).toBe(4);
    expect(cpu.halted).toBe(true);
    flags.request(InterruptSource.VBlank);
    expect(cpu.step()).toBe(4);
    expect(cpu.halted).toBe(false);
    expect(cpu.registers.pc).toBe(0x102);
  });

  it("halts hardware clocks in STOP until a joypad request wakes the CPU", () => {
    const memory = new Uint8Array(0x10000);
    memory[0x100] = 0x10;
    memory[0x101] = 0x00;
    memory[0x102] = 0x00;
    memory[0xff04] = 0x9a;
    const flags = new DmgInterruptFlags();
    let advanced = 0;
    const bus: MemoryBus = {
      read8: address => memory[address],
      write8: (address, value) => { memory[address] = value; },
    };
    const cpu = new DmgCpu(bus, { interruptFlags: flags, advanceHardware: cycles => { advanced += cycles; } });
    cpu.reset(true);

    expect(cpu.step()).toBe(4);
    expect(memory[0xff04]).toBe(0);
    expect(advanced).toBe(4);
    expect(cpu.stopped).toBe(true);

    expect(cpu.step()).toBe(0);
    expect(cpu.step()).toBe(0);
    expect(advanced).toBe(4);
    expect(cpu.totalTCycles).toBe(4);

    flags.request(InterruptSource.Joypad);
    expect(cpu.step()).toBe(4);
    expect(cpu.stopped).toBe(false);
    expect(advanced).toBe(8);
  });

  it("wakes from STOP on an enabled pending interrupt", () => {
    const { cpu, flags } = setup([0x10, 0x00, 0x00]);
    expect(cpu.step()).toBe(4);
    expect(cpu.stopped).toBe(true);
    flags.request(InterruptSource.Joypad);
    expect(cpu.step()).toBe(4);
    expect(cpu.stopped).toBe(false);
    expect(cpu.registers.pc).toBe(0x103);
  });
});
