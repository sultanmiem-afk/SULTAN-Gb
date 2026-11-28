import { describe, expect, it } from "vitest";
import { CpuFlag, DmgCpuRegisters } from "../src/cpu/registers";
import { DmgCpuAlu } from "../src/cpu/alu";

describe("LR35902 registers", () => {
  it("masks the low flag nibble and composes register pairs", () => {
    const r = new DmgCpuRegisters();
    r.af = 0x12ff;
    r.bc = 0xabcd;
    expect(r.af).toBe(0x12f0);
    expect(r.bc).toBe(0xabcd);
  });
  it("loads documented post-boot DMG register values", () => {
    const r = new DmgCpuRegisters();
    r.reset(true);
    expect([r.af, r.bc, r.de, r.hl, r.sp, r.pc]).toEqual([0x01b0,0x0013,0x00d8,0x014d,0xfffe,0x0100]);
  });
});

describe("LR35902 ALU", () => {
  it("calculates addition carry and half-carry", () => {
    const r = new DmgCpuRegisters(); const alu = new DmgCpuAlu(r);
    expect(alu.add(0x0f, 1).value).toBe(0x10);
    expect(r.f).toBe(CpuFlag.H);
    expect(alu.add(0xff, 1).value).toBe(0);
    expect(r.f).toBe(CpuFlag.Z | CpuFlag.H | CpuFlag.C);
  });
  it("calculates subtraction borrow flags", () => {
    const r = new DmgCpuRegisters(); const alu = new DmgCpuAlu(r);
    expect(alu.sub(0x10, 1).value).toBe(0x0f);
    expect(r.f).toBe(CpuFlag.N | CpuFlag.H);
    expect(alu.sub(0, 1).value).toBe(0xff);
    expect(r.f).toBe(CpuFlag.N | CpuFlag.H | CpuFlag.C);
  });
  it("preserves carry for INC/DEC and implements logical operations", () => {
    const r = new DmgCpuRegisters(); const alu = new DmgCpuAlu(r);
    r.f = CpuFlag.C;
    expect(alu.inc(0x0f).value).toBe(0x10);
    expect(r.f).toBe(CpuFlag.H | CpuFlag.C);
    expect(alu.dec(1).value).toBe(0);
    expect(r.f).toBe(CpuFlag.Z | CpuFlag.N | CpuFlag.C);
    expect(alu.and(0xf0, 0x0f).value).toBe(0);
    expect(r.f).toBe(CpuFlag.Z | CpuFlag.H);
    expect(alu.xor(0xaa, 0xaa).value).toBe(0);
    expect(r.f).toBe(CpuFlag.Z);
  });
  it("adds 16-bit values to HL without changing Z", () => {
    const r = new DmgCpuRegisters(); const alu = new DmgCpuAlu(r);
    r.hl = 0x0fff; r.f = CpuFlag.Z;
    expect(alu.addHl(1)).toBe(0x1000);
    expect(r.f).toBe(CpuFlag.Z | CpuFlag.H);
  });
});
