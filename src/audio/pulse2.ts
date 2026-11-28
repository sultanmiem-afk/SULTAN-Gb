import type { MemoryMappedDevice } from "../memory/memory-device";

export const NR21_ADDRESS = 0xff16;
export const NR22_ADDRESS = 0xff17;
export const NR23_ADDRESS = 0xff18;
export const NR24_ADDRESS = 0xff19;

const DUTY_PATTERNS = [
  [0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 1, 1, 1],
  [0, 1, 1, 1, 1, 1, 1, 0],
] as const;

/**
 * DMG channel 2: programmable pulse wave without frequency sweep.
 *
 * tick() advances the channel timer in T-cycles. The APU frame sequencer
 * must call clockLength() and clockEnvelope() on their corresponding steps.
 */
export class DmgPulse2 implements MemoryMappedDevice {
  private nr21 = 0;
  private nr22 = 0;
  private nr23 = 0;
  private nr24 = 0;

  private enabled = false;
  private lengthCounter = 0;
  private frequency = 0;
  private timer = 0;
  private dutyPosition = 0;
  private hasTriggered = false;
  private firstDutyStepMuted = true;
  private envelopeVolume = 0;
  private envelopeTimer = 0;

  read8(address: number): number {
    switch (address) {
      case NR21_ADDRESS: return 0x3f | (this.nr21 & 0xc0);
      case NR22_ADDRESS: return this.nr22;
      case NR23_ADDRESS: return 0xff;
      case NR24_ADDRESS: return 0xbf | (this.nr24 & 0x40);
      default:
        throw new RangeError(`Invalid Pulse 2 register address: 0x${address.toString(16)}.`);
    }
  }

  write8(address: number, value: number): void {
    this.assertByte(value);
    switch (address) {
      case NR21_ADDRESS:
        this.nr21 = value;
        this.lengthCounter = 64 - (value & 0x3f);
        return;
      case NR22_ADDRESS:
        this.nr22 = value;
        if (!this.isDacEnabled()) this.enabled = false;
        return;
      case NR23_ADDRESS:
        this.nr23 = value;
        this.updateFrequencyFromRegisters();
        return;
      case NR24_ADDRESS:
        this.nr24 = value & 0x47;
        this.updateFrequencyFromRegisters();
        if ((value & 0x80) !== 0) this.trigger();
        return;
      default:
        throw new RangeError(`Invalid Pulse 2 register address: 0x${address.toString(16)}.`);
    }
  }

  /** Advance the pulse timer by an integer number of T-cycles. */
  tick(tCycles: number): void {
    this.assertCycles(tCycles);
    if (!this.hasTriggered) return;
    for (let cycle = 0; cycle < tCycles; cycle += 1) {
      if (this.timer > 0) this.timer -= 1;
      if (this.timer === 0) {
        this.timer = this.periodInTCycles();
        this.dutyPosition = (this.dutyPosition + 1) & 7;
        this.firstDutyStepMuted = false;
      }
    }
  }

  /** Clock the length counter (frame-sequencer steps 0, 2, 4, and 6). */
  clockLength(): void {
    if ((this.nr24 & 0x40) !== 0 && this.lengthCounter > 0) {
      this.lengthCounter -= 1;
      if (this.lengthCounter === 0) this.enabled = false;
    }
  }

  /** Clock the volume envelope (frame-sequencer step 7). */
  clockEnvelope(): void {
    const period = this.envelopePeriod() || 8;
    if (this.envelopeTimer > 0) this.envelopeTimer -= 1;
    if (this.envelopeTimer !== 0) return;

    this.envelopeTimer = period;
    const increasing = (this.nr22 & 0x08) !== 0;
    if (increasing && this.envelopeVolume < 15) this.envelopeVolume += 1;
    else if (!increasing && this.envelopeVolume > 0) this.envelopeVolume -= 1;
  }

  /** Current 4-bit DAC level; zero means silence. */
  sample(): number {
    if (!this.enabled || !this.isDacEnabled()) return 0;
    if (this.firstDutyStepMuted) return 0;
    const duty = (this.nr21 >>> 6) & 0x03;
    return DUTY_PATTERNS[duty][this.dutyPosition] === 1
      ? this.envelopeVolume
      : 0;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getFrequency(): number {
    return this.frequency;
  }

  getLengthCounter(): number {
    return this.lengthCounter;
  }

  private trigger(): void {
    this.enabled = this.isDacEnabled();
    if (this.lengthCounter === 0) this.lengthCounter = 64;
    // Trigger reloads the upper timer bits but preserves the low two T-cycle phase bits.
    this.timer = this.periodInTCycles() | (this.timer & 0x03);
    if (!this.hasTriggered) this.firstDutyStepMuted = true;
    this.hasTriggered = true;
    this.envelopeVolume = (this.nr22 >>> 4) & 0x0f;
    this.envelopeTimer = this.envelopePeriod() || 8;
  }

  private updateFrequencyFromRegisters(): void {
    this.frequency = ((this.nr24 & 0x07) << 8) | this.nr23;
  }

  private periodInTCycles(): number {
    return (2048 - this.frequency) * 4;
  }

  private envelopePeriod(): number {
    return this.nr22 & 0x07;
  }

  private isDacEnabled(): boolean {
    return (this.nr22 & 0xf8) !== 0;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(`Invalid Pulse 2 byte: ${value}. Expected 0x00-0xFF.`);
    }
  }

  private assertCycles(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) {
      throw new RangeError(`Invalid T-cycle count: ${tCycles}. Expected a non-negative integer.`);
    }
  }
}
