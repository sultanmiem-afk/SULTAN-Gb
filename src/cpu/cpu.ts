import type { MemoryBus } from "../memory/memory-bus";
import { CpuFlag, DmgCpuRegisters } from "./registers";
import { DmgCpuAlu } from "./alu";
import { InterruptSource, type DmgInterruptFlags } from "../memory/interrupt-flags";
import type { DmgInterruptEnable } from "../memory/interrupt-enable";

export interface DmgCpuOptions {
  readonly advanceHardware?: (tCycles: number) => void;
  readonly interruptFlags?: Pick<DmgInterruptFlags, "getPendingMask" | "clear">;
  readonly interruptEnable?: Pick<DmgInterruptEnable, "getEnabledMask">;
}
const R8 = ["b", "c", "d", "e", "h", "l", "hl", "a"] as const;
const RP = ["bc", "de", "hl", "sp"] as const;

/**
 * LR35902 execution core. step() returns T-cycles and advances attached
 * hardware through advanceHardware. Unimplemented/illegal opcodes throw.
 */
export class DmgCpu {
  readonly registers = new DmgCpuRegisters();
  readonly alu = new DmgCpuAlu(this.registers);
  halted = false;
  stopped = false;
  ime = false;
  private imeDelay = 0;
  private cyclesValue = 0;
  private advancedCycles = 0;
  private haltBug = false;

  constructor(private readonly bus: MemoryBus, private readonly options: DmgCpuOptions = {}) {}

  get totalTCycles(): number { return this.cyclesValue; }

  reset(postBoot = false): void {
    this.registers.reset(postBoot);
    this.halted = false; this.stopped = false; this.ime = false; this.imeDelay = 0;
    this.haltBug = false;
    this.cyclesValue = 0;
    this.advancedCycles = 0;
  }

  step(): number {
    this.advancedCycles = 0;
    const pending = this.pendingInterrupts();
    if (this.stopped) {
      // DMG STOP wakes on the joypad request line, independently of IE.
      const requested = this.options.interruptFlags?.getPendingMask() ?? this.bus.read8(0xff0f);
      // STOP halts the oscillator: no CPU or peripheral clocks advance
      // until a joypad request line wakes the processor.
      if ((requested & (1 << InterruptSource.Joypad)) === 0) return 0;
      this.stopped = false;
    }
    if (this.halted) {
      if (pending === 0) return this.finish(4);
      this.halted = false;
    }
    if (this.ime && pending !== 0) return this.serviceInterrupt(pending);

    const opcodeAddress = this.registers.pc;
    const opcode = this.fetch8();
    const cycles = this.execute(opcode, opcodeAddress);
    if (this.imeDelay > 0) {
      this.imeDelay -= 1;
      if (this.imeDelay === 0) this.ime = true;
    }
    return this.finish(cycles);
  }

  private pendingInterrupts(): number {
    const requested = this.options.interruptFlags?.getPendingMask() ?? this.bus.read8(0xff0f);
    const enabled = this.options.interruptEnable?.getEnabledMask() ?? this.bus.read8(0xffff);
    return requested & enabled & 0x1f;
  }

  private serviceInterrupt(pending: number): number {
    let bit = 0;
    while (((pending >>> bit) & 1) === 0) bit += 1;
    if (this.options.interruptFlags) {
      this.options.interruptFlags.clear(bit as InterruptSource);
    } else {
      this.bus.write8(0xff0f, this.bus.read8(0xff0f) & ~(1 << bit));
    }
    this.ime = false;
    this.imeDelay = 0;
    this.halted = false;
    this.stopped = false;
    this.push16(this.registers.pc);
    this.registers.pc = 0x40 + bit * 8;
    return this.finish(20);
  }

  private execute(op: number, address: number): number {
    const x = op >>> 6, y = (op >>> 3) & 7, z = op & 7, p = y >>> 1, q = y & 1;
    if (x === 0) {
      switch (z) {
        case 0:
          if (y === 0) return 4;
          if (y === 1) { const a = this.fetch16(); this.write16(a, this.registers.sp); return 20; }
          if (y === 2) {
            this.fetch8Raw();
            // STOP resets DIV on DMG before suspending the system clock.
            this.bus.write8(0xff04, 0);
            this.stopped = true;
            return 4;
          }
          if (y === 3) { this.relativeJump(this.signed(this.fetch8())); return 12; }
          { const offset = this.signed(this.fetch8()); if (this.condition(y - 4)) { this.relativeJump(offset); return 12; } return 8; }
        case 1:
          if (q === 0) { this.setRp(p, this.fetch16()); return 12; }
          this.registers.hl = this.alu.addHl(this.getRp(p)); return 8;
        case 2: {
          const address = this.getIndirectAddress(p);
          if (q === 0) this.writeBus(address, this.registers.a);
          else this.registers.a = this.readBus(address);
          if (p === 2) this.registers.hl = (this.registers.hl + 1) & 0xffff;
          if (p === 3) this.registers.hl = (this.registers.hl - 1) & 0xffff;
          return 8;
        }
        case 3: this.setRp(p, (this.getRp(p) + (q ? -1 : 1)) & 0xffff); return 8;
        case 4: { const value = this.alu.inc(this.readR(y)); this.writeR(y, value.value); return y === 6 ? 12 : 4; }
        case 5: { const value = this.alu.dec(this.readR(y)); this.writeR(y, value.value); return y === 6 ? 12 : 4; }
        case 6: { const value = this.fetch8(); this.writeR(y, value); return y === 6 ? 12 : 8; }
        case 7: return this.miscAccumulator(y);
      }
    }
    if (x === 1) {
      if (y === 6 && z === 6) {
        if (!this.ime && this.pendingInterrupts() !== 0) this.haltBug = true;
        else this.halted = true;
        return 4;
      }
      this.writeR(y, this.readR(z)); return y === 6 || z === 6 ? 8 : 4;
    }
    if (x === 2) { this.applyAlu(y, this.readR(z)); return z === 6 ? 8 : 4; }

    switch (z) {
      case 0:
        if (y < 4) { if (this.condition(y)) { this.registers.pc = this.pop16(); return 20; } return 8; }
        if (y === 4) { this.writeBus(0xff00 + this.fetch8(), this.registers.a); return 12; }
        if (y === 5) { const raw = this.fetch8(); const value = this.signed(raw); this.registers.sp = this.addSignedToSp(value, raw); return 16; }
        if (y === 6) { this.registers.a = this.readBus(0xff00 + this.fetch8()); return 12; }
        { const raw = this.fetch8(); const value = this.signed(raw); this.registers.hl = this.addSignedToSp(value, raw); return 12; }
      case 1:
        if (q === 0) { this.setRp2(p, this.pop16()); return 12; }
        if (p === 0) { this.registers.pc = this.pop16(); return 16; }
        if (p === 1) { this.registers.pc = this.pop16(); this.ime = true; this.imeDelay = 0; return 16; }
        if (p === 2) { this.registers.pc = this.registers.hl; return 4; }
        this.registers.sp = this.registers.hl; return 8;
      case 2:
        if (y < 4) { const target = this.fetch16(); if (this.condition(y)) { this.registers.pc = target; return 16; } return 12; }
        if (y === 4) { this.writeBus(0xff00 + this.registers.c, this.registers.a); return 8; }
        if (y === 5) { const a = this.fetch16(); this.writeBus(a, this.registers.a); return 16; }
        if (y === 6) { this.registers.a = this.readBus(0xff00 + this.registers.c); return 8; }
        { const a = this.fetch16(); this.registers.a = this.readBus(a); return 16; }
      case 3:
        if (y === 0) { this.registers.pc = this.fetch16(); return 16; }
        if (y === 1) return this.executeCb(this.fetch8());
        if (y === 6) { this.ime = false; this.imeDelay = 0; return 4; }
        if (y === 7) { if (!this.ime && this.imeDelay === 0) this.imeDelay = 2; return 4; }
        throw new Error(`Illegal LR35902 opcode 0x${op.toString(16)} at 0x${address.toString(16)}.`);
      case 4:
        if (y < 4) { const target = this.fetch16(); if (this.condition(y)) { this.push16(this.registers.pc); this.registers.pc = target; return 24; } return 12; }
        throw new Error(`Illegal LR35902 opcode 0x${op.toString(16)} at 0x${address.toString(16)}.`);
      case 5:
        if (q === 0) { this.push16(this.getRp2(p)); return 16; }
        if (p === 0) { const target = this.fetch16(); this.push16(this.registers.pc); this.registers.pc = target; return 24; }
        throw new Error(`Illegal LR35902 opcode 0x${op.toString(16)} at 0x${address.toString(16)}.`);
      case 6: this.applyAlu(y, this.fetch8()); return 8;
      case 7: this.push16(this.registers.pc); this.registers.pc = y * 8; return 16;
    }
    throw new Error(`Unknown opcode 0x${op.toString(16)}.`);
  }

  private executeCb(op: number): number {
    const x = op >>> 6, y = (op >>> 3) & 7, z = op & 7;
    const value = this.readR(z);
    if (x === 0) {
      let result = value; let carry = 0;
      switch (y) {
        case 0: carry = value >>> 7; result = ((value << 1) | carry) & 0xff; break;
        case 1: carry = value & 1; result = (value >>> 1) | (carry << 7); break;
        case 2: { const old = this.registers.getFlag(CpuFlag.C) ? 1 : 0; carry = value >>> 7; result = ((value << 1) | old) & 0xff; break; }
        case 3: { const old = this.registers.getFlag(CpuFlag.C) ? 1 : 0; carry = value & 1; result = (value >>> 1) | (old << 7); break; }
        case 4: carry = value >>> 7; result = (value << 1) & 0xff; break;
        case 5: carry = value & 1; result = (value >>> 1) | (value & 0x80); break;
        case 6: result = ((value << 4) | (value >>> 4)) & 0xff; break;
        case 7: carry = value & 1; result = value >>> 1; break;
      }
      this.registers.f = (result === 0 ? CpuFlag.Z : 0) | (carry ? CpuFlag.C : 0);
      this.writeR(z, result);
    } else if (x === 1) {
      const set = (value & (1 << y)) !== 0;
      this.registers.f = (this.registers.f & CpuFlag.C) | CpuFlag.H | (!set ? CpuFlag.Z : 0);
    } else {
      const result = x === 2 ? value & ~(1 << y) : value | (1 << y);
      this.writeR(z, result);
    }
    return z === 6 ? (x === 1 ? 12 : 16) : 8;
  }

  private miscAccumulator(y: number): number {
    const a = this.registers.a;
    switch (y) {
      case 0: { const c = a >>> 7; this.registers.a = ((a << 1) | c) & 0xff; this.registers.f = c ? CpuFlag.C : 0; break; }
      case 1: { const c = a & 1; this.registers.a = (a >>> 1) | (c << 7); this.registers.f = c ? CpuFlag.C : 0; break; }
      case 2: { const old = this.registers.getFlag(CpuFlag.C) ? 1 : 0; const c = a >>> 7; this.registers.a = ((a << 1) | old) & 0xff; this.registers.f = c ? CpuFlag.C : 0; break; }
      case 3: { const old = this.registers.getFlag(CpuFlag.C) ? 1 : 0; const c = a & 1; this.registers.a = (a >>> 1) | (old << 7); this.registers.f = c ? CpuFlag.C : 0; break; }
      case 4: this.daa(); break;
      case 5: this.registers.a ^= 0xff; this.registers.f = (this.registers.f & (CpuFlag.Z | CpuFlag.C)) | CpuFlag.N | CpuFlag.H; break;
      case 6: this.registers.f = (this.registers.f & CpuFlag.Z) | CpuFlag.C; break;
      case 7: this.registers.f = (this.registers.f & CpuFlag.Z) | (this.registers.getFlag(CpuFlag.C) ? 0 : CpuFlag.C); break;
    }
    return 4;
  }

  private daa(): void {
    let a = this.registers.a; const n = this.registers.getFlag(CpuFlag.N);
    let correction = 0; let carry = this.registers.getFlag(CpuFlag.C);
    if (!n) {
      if (this.registers.getFlag(CpuFlag.H) || (a & 0x0f) > 9) correction |= 0x06;
      if (carry || a > 0x99) { correction |= 0x60; carry = true; }
      a = (a + correction) & 0xff;
    } else {
      if (this.registers.getFlag(CpuFlag.H)) correction |= 0x06;
      if (carry) correction |= 0x60;
      a = (a - correction) & 0xff;
    }
    this.registers.a = a;
    this.registers.f = (a === 0 ? CpuFlag.Z : 0) | (n ? CpuFlag.N : 0) | (carry ? CpuFlag.C : 0);
  }

  private applyAlu(operation: number, value: number): void {
    const a = this.registers.a;
    switch (operation) {
      case 0: this.registers.a = this.alu.add(a, value).value; break;
      case 1: this.registers.a = this.alu.add(a, value, this.registers.getFlag(CpuFlag.C) ? 1 : 0).value; break;
      case 2: this.registers.a = this.alu.sub(a, value).value; break;
      case 3: this.registers.a = this.alu.sub(a, value, this.registers.getFlag(CpuFlag.C) ? 1 : 0).value; break;
      case 4: this.registers.a = this.alu.and(a, value).value; break;
      case 5: this.registers.a = this.alu.xor(a, value).value; break;
      case 6: this.registers.a = this.alu.or(a, value).value; break;
      case 7: this.alu.cp(a, value); break;
    }
  }

  private readR(index: number): number { return index === 6 ? this.readBus(this.registers.hl) : this.registers[R8[index] as Exclude<typeof R8[number], "hl">]; }
  private writeR(index: number, value: number): void {
    if (index === 6) this.writeBus(this.registers.hl, value);
    else this.registers[R8[index] as Exclude<typeof R8[number], "hl">] = value;
  }
  private getRp(index: number): number { return this.registers[RP[index] as "bc" | "de" | "hl"] ?? this.registers.sp; }
  private setRp(index: number, value: number): void {
    if (index === 3) this.registers.sp = value;
    else this.registers[RP[index] as "bc" | "de" | "hl"] = value;
  }
  private getRp2(index: number): number { return index === 3 ? this.registers.af : this.getRp(index); }
  private setRp2(index: number, value: number): void {
    if (index === 3) this.registers.af = value;
    else this.setRp(index, value);
  }
  private getIndirectAddress(index: number): number {
    return index === 0 ? this.registers.bc : index === 1 ? this.registers.de : this.registers.hl;
  }
  private condition(index: number): boolean {
    return index === 0 ? !this.registers.getFlag(CpuFlag.Z)
      : index === 1 ? this.registers.getFlag(CpuFlag.Z)
      : index === 2 ? !this.registers.getFlag(CpuFlag.C)
      : this.registers.getFlag(CpuFlag.C);
  }
  private fetch8(): number {
    const value = this.readBus(this.registers.pc);
    if (this.haltBug) this.haltBug = false;
    else this.registers.pc = (this.registers.pc + 1) & 0xffff;
    return value;
  }
  private fetch8Raw(): number {
    const value = this.bus.read8(this.registers.pc);
    this.registers.pc = (this.registers.pc + 1) & 0xffff;
    return value;
  }
  private readBus(address: number): number {
    this.advanceMachineCycle();
    return this.bus.read8(address);
  }
  private writeBus(address: number, value: number): void {
    this.advanceMachineCycle();
    this.bus.write8(address, value);
  }
  private advanceMachineCycle(): void {
    this.options.advanceHardware?.(4);
    this.cyclesValue += 4;
    this.advancedCycles += 4;
  }
  private fetch16(): number { const low = this.fetch8(); return low | (this.fetch8() << 8); }
  private write16(address: number, value: number): void { this.writeBus(address, value & 0xff); this.writeBus((address + 1) & 0xffff, value >>> 8); }
  private push16(value: number): void { this.registers.sp = (this.registers.sp - 1) & 0xffff; this.writeBus(this.registers.sp, value >>> 8); this.registers.sp = (this.registers.sp - 1) & 0xffff; this.writeBus(this.registers.sp, value & 0xff); }
  private pop16(): number { const low = this.readBus(this.registers.sp); this.registers.sp = (this.registers.sp + 1) & 0xffff; const high = this.readBus(this.registers.sp); this.registers.sp = (this.registers.sp + 1) & 0xffff; return low | (high << 8); }
  private relativeJump(offset: number): void { this.registers.pc = (this.registers.pc + offset) & 0xffff; }
  private signed(value: number): number { return value < 0x80 ? value : value - 0x100; }
  private addSignedToSp(offset: number, rawOffset: number): number {
    const sp = this.registers.sp; const result = (sp + offset) & 0xffff;
    const halfCarry = ((sp & 0x0f) + (rawOffset & 0x0f)) > 0x0f;
    const carry = ((sp & 0xff) + rawOffset) > 0xff;
    this.registers.f = (halfCarry ? CpuFlag.H : 0) | (carry ? CpuFlag.C : 0);
    return result;
  }
  private finish(cycles: number): number {
    const remaining = cycles - this.advancedCycles;
    if (remaining < 0) {
      throw new Error("CPU instruction used " + this.advancedCycles + " T-cycles but declares " + cycles + ".");
    }
    for (let offset = 0; offset < remaining; offset += 4) this.advanceMachineCycle();
    return cycles;
  }
}
