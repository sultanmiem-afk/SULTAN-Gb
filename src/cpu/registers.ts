export const CpuFlag = { Z: 0x80, N: 0x40, H: 0x20, C: 0x10 } as const;

/** LR35902 8/16-bit register file. F's lower nibble is always zero. */
export class DmgCpuRegisters {
  private aValue = 0;
  private fValue = 0;
  private bValue = 0;
  private cValue = 0;
  private dValue = 0;
  private eValue = 0;
  private hValue = 0;
  private lValue = 0;
  sp = 0;
  pc = 0;

  get a(): number { return this.aValue; } set a(v: number) { this.aValue = this.byte(v); }
  get f(): number { return this.fValue; } set f(v: number) { this.fValue = this.byte(v) & 0xf0; }
  get b(): number { return this.bValue; } set b(v: number) { this.bValue = this.byte(v); }
  get c(): number { return this.cValue; } set c(v: number) { this.cValue = this.byte(v); }
  get d(): number { return this.dValue; } set d(v: number) { this.dValue = this.byte(v); }
  get e(): number { return this.eValue; } set e(v: number) { this.eValue = this.byte(v); }
  get h(): number { return this.hValue; } set h(v: number) { this.hValue = this.byte(v); }
  get l(): number { return this.lValue; } set l(v: number) { this.lValue = this.byte(v); }

  get af(): number { return (this.a << 8) | this.f; }
  set af(v: number) { this.assertWord(v); this.a = (v >>> 8) & 0xff; this.f = v & 0xff; }
  get bc(): number { return (this.b << 8) | this.c; }
  set bc(v: number) { this.assertWord(v); this.b = (v >>> 8) & 0xff; this.c = v & 0xff; }
  get de(): number { return (this.d << 8) | this.e; }
  set de(v: number) { this.assertWord(v); this.d = (v >>> 8) & 0xff; this.e = v & 0xff; }
  get hl(): number { return (this.h << 8) | this.l; }
  set hl(v: number) { this.assertWord(v); this.h = (v >>> 8) & 0xff; this.l = v & 0xff; }

  getFlag(flag: number): boolean { return (this.f & flag) !== 0; }
  setFlag(flag: number, enabled: boolean): void {
    if (![CpuFlag.Z, CpuFlag.N, CpuFlag.H, CpuFlag.C].includes(flag as never)) throw new RangeError("Invalid CPU flag.");
    this.f = enabled ? this.f | flag : this.f & ~flag;
  }
  reset(postBoot = false): void {
    this.af = postBoot ? 0x01b0 : 0;
    this.bc = postBoot ? 0x0013 : 0;
    this.de = postBoot ? 0x00d8 : 0;
    this.hl = postBoot ? 0x014d : 0;
    this.sp = postBoot ? 0xfffe : 0;
    this.pc = postBoot ? 0x0100 : 0;
  }
  private byte(v: number): number {
    if (!Number.isInteger(v) || v < 0 || v > 0xff) throw new RangeError("CPU register value must be a byte.");
    return v;
  }
  private assertWord(v: number): void {
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) throw new RangeError("CPU register pair must be a 16-bit word.");
  }
}
