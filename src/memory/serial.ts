import type { MemoryMappedDevice } from "./memory-device";
import { InterruptSource, type DmgInterruptFlags } from "./interrupt-flags";

export const SERIAL_DATA_ADDRESS = 0xff01;
export const SERIAL_CONTROL_ADDRESS = 0xff02;
export const SERIAL_T_CYCLES_PER_BIT = 512;

export interface SerialLink { exchangeBit(outgoingBit: number): number; }

/** DMG serial shift register with internal and externally clocked transfer modes. */
export class DmgSerialPort implements MemoryMappedDevice {
  private data = 0;
  private control = 0;
  private active = false;
  private internalClock = false;
  private bitCount = 0;
  private cycleRemainder = 0;

  constructor(
    private readonly interrupts: Pick<DmgInterruptFlags, "request">,
    private readonly link: SerialLink = { exchangeBit: () => 1 },
  ) {}

  get isTransferring(): boolean { return this.active; }
  get bitsTransferred(): number { return this.bitCount; }
  get usesInternalClock(): boolean { return this.internalClock; }
  peekOutputBit(): number { return (this.data >>> 7) & 1; }

  read8(address: number): number {
    if (address === SERIAL_DATA_ADDRESS) return this.data;
    if (address === SERIAL_CONTROL_ADDRESS) return 0x7e | this.control;
    throw new RangeError(`Invalid serial register address: 0x${address.toString(16)}.`);
  }

  write8(address: number, value: number): void {
    this.assertByte(value);
    if (address === SERIAL_DATA_ADDRESS) { this.data = value; return; }
    if (address !== SERIAL_CONTROL_ADDRESS) throw new RangeError(`Invalid serial register address: 0x${address.toString(16)}.`);
    this.control = value & 0x81;
    this.active = (this.control & 0x80) !== 0;
    this.internalClock = (this.control & 1) !== 0;
    this.bitCount = 0;
    this.cycleRemainder = 0;
  }

  tick(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) throw new RangeError("Serial T-cycles must be non-negative.");
    if (!this.active || !this.internalClock) return;
    this.cycleRemainder += tCycles;
    while (this.active && this.cycleRemainder >= SERIAL_T_CYCLES_PER_BIT) {
      this.cycleRemainder -= SERIAL_T_CYCLES_PER_BIT;
      const outgoing = (this.data >>> 7) & 1;
      const incoming = this.link.exchangeBit(outgoing);
      this.shiftBit(incoming);
    }
  }

  /** Clock one externally supplied bit when SC selects external clock mode. */
  clockExternalBit(incoming: number): void {
    if (incoming !== 0 && incoming !== 1) throw new RangeError("External serial input must be a single bit.");
    if (!this.active || this.internalClock) return;
    this.shiftBit(incoming);
  }

  private shiftBit(incoming: number): void {
    if (incoming !== 0 && incoming !== 1) throw new RangeError("Serial link must return a single bit.");
    this.data = ((this.data << 1) | incoming) & 0xff;
    this.bitCount += 1;
    if (this.bitCount === 8) {
      this.active = false;
      this.control &= 0x01;
      this.interrupts.request(InterruptSource.Serial);
    }
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Serial register value must be a byte.");
  }
}
