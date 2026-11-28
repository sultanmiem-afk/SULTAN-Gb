import { CpuFlag, DmgCpuRegisters } from "./registers";

export interface AluResult { readonly value: number; readonly cycles: number; }

/** LR35902 arithmetic/logic operations with documented ZNHC flag rules. */
export class DmgCpuAlu {
  constructor(private readonly registers: DmgCpuRegisters) {}
  add(a: number, b: number, carry = 0): AluResult {
    this.bytes(a, b); this.carry(carry);
    const sum = a + b + carry, value = sum & 0xff;
    this.flags(value === 0, false, ((a & 15) + (b & 15) + carry) > 15, sum > 255);
    return { value, cycles: 1 };
  }
  sub(a: number, b: number, carry = 0): AluResult {
    this.bytes(a, b); this.carry(carry);
    const diff = a - b - carry, value = diff & 0xff;
    this.flags(value === 0, true, (a & 15) < ((b & 15) + carry), diff < 0);
    return { value, cycles: 1 };
  }
  and(a: number, b: number): AluResult { this.bytes(a,b); const value=a&b; this.flags(value===0,false,true,false); return {value,cycles:1}; }
  or(a: number, b: number): AluResult { this.bytes(a,b); const value=a|b; this.flags(value===0,false,false,false); return {value,cycles:1}; }
  xor(a: number, b: number): AluResult { this.bytes(a,b); const value=a^b; this.flags(value===0,false,false,false); return {value,cycles:1}; }
  cp(a: number, b: number): void { this.sub(a,b); }
  inc(value: number): AluResult {
    this.byte(value); const result=(value+1)&255, carry=this.registers.getFlag(CpuFlag.C);
    this.flags(result===0,false,(value&15)===15,carry); return {value:result,cycles:1};
  }
  dec(value: number): AluResult {
    this.byte(value); const result=(value-1)&255, carry=this.registers.getFlag(CpuFlag.C);
    this.flags(result===0,true,(value&15)===0,carry); return {value:result,cycles:1};
  }
  addHl(value: number): number {
    if (!Number.isInteger(value)||value<0||value>65535) throw new RangeError("ALU word operand must be 16-bit.");
    const hl=this.registers.hl, sum=hl+value, z=this.registers.getFlag(CpuFlag.Z);
    this.flags(z,false,((hl&4095)+(value&4095))>4095,sum>65535); return sum&65535;
  }
  private flags(z:boolean,n:boolean,h:boolean,c:boolean):void {
    this.registers.f=(z?CpuFlag.Z:0)|(n?CpuFlag.N:0)|(h?CpuFlag.H:0)|(c?CpuFlag.C:0);
  }
  private byte(value:number):void {
    if(!Number.isInteger(value)||value<0||value>255) throw new RangeError("ALU operand must be a byte.");
  }
  private bytes(a:number,b:number):void { this.byte(a); this.byte(b); }
  private carry(value:number):void { if(value!==0&&value!==1) throw new RangeError("Carry input must be 0 or 1."); }
}
