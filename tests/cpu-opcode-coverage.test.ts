import { describe, expect, it } from "vitest";
import { DmgCpu } from "../src/cpu/cpu";
import type { MemoryBus } from "../src/memory/memory-bus";

const ILLEGAL_OPCODES = [0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd];

function createCpu(program: number[]): DmgCpu {
  const memory = new Uint8Array(0x10000);
  program.forEach((value, index) => { memory[0x100 + index] = value; });
  const bus: MemoryBus = {
    read8: address => memory[address & 0xffff],
    write8: (address, value) => { memory[address & 0xffff] = value & 0xff; },
  };
  const cpu = new DmgCpu(bus);
  cpu.reset(true);
  cpu.registers.bc = 0xc100;
  cpu.registers.de = 0xc200;
  cpu.registers.hl = 0xc000;
  cpu.registers.sp = 0xd000;
  cpu.registers.f = 0;
  return cpu;
}

describe("LR35902 opcode decode coverage", () => {
  it("executes every documented primary opcode and rejects only the 11 illegal opcodes", () => {
    let executed = 0;
    for (let opcode = 0; opcode < 0x100; opcode += 1) {
      const cpu = createCpu([opcode, 0x00, 0x00]);
      if (ILLEGAL_OPCODES.includes(opcode)) {
        expect(() => cpu.step(), `opcode 0x${opcode.toString(16)} must be illegal`).toThrow(/Illegal LR35902 opcode/);
      } else {
        expect(() => cpu.step(), `opcode 0x${opcode.toString(16)} must execute`).not.toThrow();
        expect(cpu.totalTCycles).toBeGreaterThan(0);
        executed += 1;
      }
    }
    expect(executed).toBe(245);
  });

  it("keeps the low flag nibble clear after every CB operation", () => {
    for (let opcode = 0; opcode < 0x100; opcode += 1) {
      const cpu = createCpu([0xcb, opcode]);
      cpu.registers.f = 0xff;
      cpu.step();
      expect(cpu.registers.f & 0x0f, `CB opcode 0x${opcode.toString(16)} flag low nibble`).toBe(0);
    }
  });

  it("checks taken and untaken JR conditions with their exact cycle counts", () => {
    const cases = [
      { opcode: 0x20, flag: 0x80, takenFlags: 0x00 }, // NZ
      { opcode: 0x28, flag: 0x80, takenFlags: 0x80 }, // Z
      { opcode: 0x30, flag: 0x10, takenFlags: 0x00 }, // NC
      { opcode: 0x38, flag: 0x10, takenFlags: 0x10 }, // C
    ];
    for (const entry of cases) {
      const taken = createCpu([entry.opcode, 0x02]);
      taken.registers.f = entry.takenFlags;
      expect(taken.step()).toBe(12);
      expect(taken.registers.pc).toBe(0x104);

      const untaken = createCpu([entry.opcode, 0x02]);
      untaken.registers.f = entry.takenFlags ^ entry.flag;
      expect(untaken.step()).toBe(8);
      expect(untaken.registers.pc).toBe(0x102);
    }
  });

  it("executes all 256 CB-prefixed opcodes", () => {
    for (let opcode = 0; opcode < 0x100; opcode += 1) {
      const cpu = createCpu([0xcb, opcode]);
      expect(() => cpu.step(), `CB opcode 0x${opcode.toString(16)} must execute`).not.toThrow();
      const group = opcode >>> 6;
      const target = opcode & 7;
      const expectedCycles = target === 6 ? (group === 1 ? 12 : 16) : 8;
      expect(cpu.totalTCycles, `CB opcode 0x${opcode.toString(16)} cycle count`).toBe(expectedCycles);
    }
  });
});
