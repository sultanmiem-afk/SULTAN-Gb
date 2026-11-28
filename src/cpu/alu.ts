import { CpuFlag, DmgCpuRegisters } from "./registers";

export interface AluResult { readonly value: number; readonly cycles: number; }

/** LR35902 8-bit arithmetic/logic operations with exact ZNHC flag rules. */
export class DmgCpuAlu {
  constructor(private readonly registers: DmgCpuRegisters) {}

  add(a: number, b: number, carry = 0): AluResult {
    this.bytes(a, b); this.carry(carry);
    const sum = a + b + carry;
    const value = sum & 0xff;
    this.flags(value === 0, false, ((a & 0xf) + (b & 0xf) + carry) > 0xf, sum > 0xff);
    return { value, cycles: 1 };
  }
  sub(a: number, b: number, carry = 0): AluResult {
    this.bytes(a, b); this.carry(carry);
    const diff = a - b - carry;
    const value = diff & 0xff;
    this.flags(value === 0, true, (a & 0xf) < ((b & 0xf) + carry), diff < 0);
    return { value, cycles: 1 };
  }
  and(a: number, b: number): AluResult {
    this.bytes(a, b); const value = a & b;
    this.flags(value === 0, false, true, false); return { value, cycles: 1 };
  }
  or(a: number, b: number): AluResult {
    this.bytes(a, b); const value = a | b;
    this.flags(value === 0, false, false, false); return { value, cycles: 1 };
  }
  xor(a: number, b: number): AluResult {
    this.bytes(a, b); const value = a ^ b;
    this.flags(value === 0, false, false, false); return { value, cycles: 1 };
  }
  cp(a: number, b: number): void { this.sub(a, b); }
  inc(value: number): AluResult {
    this.byte(value); const result = (value + 1) & 0xff;
    const carry = this.registers.getFlag(CpuFlag.C);
    this.flags(result === 0, false, (value & 0xf) === 0xf, carry);
    return { value: result, cycles: 1 };
  }
  dec(value: number): AluResult {
    this.byte(value); const result = (value - 1) & 0xff;
    const carry = this.registers.getFlag(CpuFlag.C);
    this.flags(result === 0, true, (value & 0xf) === 0, carry);
    return { value: result, cycles: 1 };
  }
  addHl(value: number): number {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new RangeError("ALU word operand must be 16-bit.");
    const hl = this.registers.hl; const sum = hl + value;
    const z = this.registers.getFlag(CpuFlag.Z);
    this.flags(z, false, ((hl & 0xfff) + (value & 0xfff)) > 0xfff, sum > 0xffff);
    return sum & 0xffff;
  }
  private flags(z: boolean, n: boolean, h: boolean, c: boolean): void {
    this.registers.f = (z ? CpuFlag.Z : 0) | (n ? CpuFlag.N : 0) | (h ? CpuFlag.H : 0) | (c ? CpuFlag.C : 0);
  }
  private byte(value: number): void {\n    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("ALU operand must be a byte.");\n  }\n  private bytes(a: number, b: number): void {
    for (const value of [a, b]) if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("ALU operands must be bytes.");
  }
  private carry(value: number): void { if (value !== 0 && value !== 1) throw new RangeError("Carry input must be 0 or 1."); }
}
