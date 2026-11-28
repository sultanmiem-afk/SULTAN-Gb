import type { MemoryMappedDevice } from "../memory/memory-device";

export const NR41_ADDRESS = 0xff20;
export const NR42_ADDRESS = 0xff21;
export const NR43_ADDRESS = 0xff22;
export const NR44_ADDRESS = 0xff23;

const MAX_LFSR = 0x7fff;
const DIVISOR_TABLE = [8, 16, 32, 48, 64, 80, 96, 112] as const;

/**
 * DMG channel 4: noise generator driven by a 15-bit LFSR.
 *
 * tick() advances the noise timer in T-cycles. The APU frame sequencer
 * must call clockLength() and clockEnvelope() on their matching steps.
 * This models the digital generator; analog mixing and hardware-specific
 * envelope quirks are handled elsewhere / remain out of scope.
 */
export class DmgNoiseChannel implements MemoryMappedDevice {
  private nr42 = 0;
  private nr43 = 0;
  private nr44 = 0;

  private enabled = false;
  private lengthCounter = 0;
  private timer = 0;
  private lfsr = MAX_LFSR;
  private envelopeVolume = 0;
  private envelopeTimer = 0;
  private envelopeRunning = false;

  read8(address: number): number {
    switch (address) {
      case NR41_ADDRESS: return 0xff;
      case NR42_ADDRESS: return this.nr42;
      case NR43_ADDRESS: return this.nr43;
      case NR44_ADDRESS: return 0xbf | (this.nr44 & 0x40);
      default:
        throw new RangeError(`Invalid Noise channel register address: 0x${address.toString(16)}.`);
    }
  }

  write8(address: number, value: number): void {
    this.assertByte(value);

    switch (address) {
      case NR41_ADDRESS:
        this.lengthCounter = 64 - (value & 0x3f);
        return;
      case NR42_ADDRESS:
        this.nr42 = value;
        if (!this.isDacEnabled()) this.enabled = false;
        return;
      case NR43_ADDRESS:
        this.nr43 = value;
        return;
      case NR44_ADDRESS:
        this.nr44 = value & 0x40;
        if ((value & 0x80) !== 0) this.trigger();
        return;
      default:
        throw new RangeError(`Invalid Noise channel register address: 0x${address.toString(16)}.`);
    }
  }

  /** Advance the LFSR timer by an integer number of T-cycles. */
  tick(tCycles: number): void {
    this.assertCycles(tCycles);
    if (!this.enabled || this.clockShiftStopsLfsr()) return;
    if (tCycles === 0) return;
    const period = this.periodInTCycles();
    if (this.timer === 0) this.timer = period;
    const edges = tCycles >= this.timer
      ? 1 + Math.floor((tCycles - this.timer) / period)
      : 0;
    if (edges === 0) {
      this.timer -= tCycles;
      return;
    }
    const remainder = (tCycles - this.timer) % period;
    this.timer = period - remainder;
    // The LFSR advances only on divider edges, not on every CPU T-cycle.
    for (let edge = 0; edge < edges; edge += 1) this.clockLfsr();
  }

  /** Clock the length counter (frame-sequencer steps 0, 2, 4, and 6). */
  clockLength(): void {
    if ((this.nr44 & 0x40) !== 0 && this.lengthCounter > 0) {
      this.lengthCounter -= 1;
      if (this.lengthCounter === 0) this.enabled = false;
    }
  }

  /** Clock the volume envelope (frame-sequencer step 7). */
  clockEnvelope(): void {
    if (!this.enabled || !this.envelopeRunning) return;

    const period = this.envelopePeriod() || 8;
    if (this.envelopeTimer > 0) this.envelopeTimer -= 1;
    if (this.envelopeTimer !== 0) return;

    this.envelopeTimer = period;
    const increasing = (this.nr42 & 0x08) !== 0;
    if (increasing && this.envelopeVolume < 15) this.envelopeVolume += 1;
    else if (!increasing && this.envelopeVolume > 0) this.envelopeVolume -= 1;
    else this.envelopeRunning = false;
  }

  /** Current 4-bit digital DAC level; zero means silence. */
  sample(): number {
    if (!this.enabled || !this.isDacEnabled() || (this.lfsr & 0x01) !== 0) {
      return 0;
    }
    return this.envelopeVolume;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getLengthCounter(): number {
    return this.lengthCounter;
  }

  getLfsr(): number {
    return this.lfsr;
  }

  getEnvelopeVolume(): number {
    return this.envelopeVolume;
  }

  getTimerPeriod(): number {
    return this.periodInTCycles();
  }

  powerOff(): void {
    this.nr42 = this.nr43 = this.nr44 = 0;
    this.enabled = false; this.timer = 0; this.lfsr = MAX_LFSR;
    this.envelopeVolume = this.envelopeTimer = 0; this.envelopeRunning = false;
  }
  private trigger(): void {
    this.enabled = this.isDacEnabled();
    if (this.lengthCounter === 0) this.lengthCounter = 64;
    this.lfsr = MAX_LFSR;
    this.timer = this.periodInTCycles();
    this.envelopeVolume = (this.nr42 >>> 4) & 0x0f;
    this.envelopeTimer = this.envelopePeriod() || 8;
    this.envelopeRunning = true;
  }

  private clockLfsr(): void {
    const feedback = (this.lfsr & 0x01) ^ ((this.lfsr >>> 1) & 0x01);
    this.lfsr = (this.lfsr >>> 1) | (feedback << 14);

    if ((this.nr43 & 0x08) !== 0) {
      this.lfsr = (this.lfsr & ~(1 << 6)) | (feedback << 6);
    }
    this.lfsr &= MAX_LFSR;
  }

  private periodInTCycles(): number {
    const divisorCode = this.nr43 & 0x07;
    const clockShift = (this.nr43 >>> 4) & 0x0f;
    if (clockShift >= 14) return 0;
    return DIVISOR_TABLE[divisorCode] * (2 ** clockShift);
  }

  private clockShiftStopsLfsr(): boolean {
    return ((this.nr43 >>> 4) & 0x0f) >= 14;
  }

  private envelopePeriod(): number {
    return this.nr42 & 0x07;
  }

  isDacEnabled(): boolean {
    return (this.nr42 & 0xf8) !== 0;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(`Invalid Noise channel byte: ${value}. Expected 0x00-0xFF.`);
    }
  }

  private assertCycles(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) {
      throw new RangeError(`Invalid T-cycle count: ${tCycles}. Expected a non-negative integer.`);
    }
  }
}
