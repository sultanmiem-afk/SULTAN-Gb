import type { MemoryMappedDevice } from "../memory/memory-device";
import {
  assertPulseByte,
  assertPulseCycles,
  pulseDacEnabled,
  pulseEnvelopePeriod,
  pulsePeriodInTCycles,
  pulseSampleLevel,
} from "./pulse-channel-common";

export const NR10_ADDRESS = 0xff10;
export const NR11_ADDRESS = 0xff11;
export const NR12_ADDRESS = 0xff12;
export const NR13_ADDRESS = 0xff13;
export const NR14_ADDRESS = 0xff14;

const MAX_FREQUENCY = 2047;

/**
 * DMG channel 1: programmable pulse wave with frequency sweep.
 *
 * tick() advances the channel timer in T-cycles. The APU frame sequencer
 * must call clockLength(), clockSweep(), and clockEnvelope() on their
 * corresponding frame-sequencer steps.
 */
export class DmgPulse1 implements MemoryMappedDevice {
  private nr10 = 0;
  private nr11 = 0;
  private nr12 = 0;
  private nr13 = 0;
  private nr14 = 0;

  private enabled = false;
  private lengthCounter = 0;
  private frequency = 0;
  private timer = 0;
  private dutyPosition = 0;
  private hasTriggered = false;
  private firstDutyStepMuted = true;

  private envelopeVolume = 0;
  private envelopeTimer = 0;
  private envelopeRunning = false;

  private sweepShadowFrequency = 0;
  private sweepTimer = 0;
  private sweepEnabled = false;
  private negateWasUsed = false;

  read8(address: number): number {
    switch (address) {
      case NR10_ADDRESS: return 0x80 | this.nr10;
      case NR11_ADDRESS: return 0x3f | (this.nr11 & 0xc0);
      case NR12_ADDRESS: return this.nr12;
      case NR13_ADDRESS: return 0xff;
      case NR14_ADDRESS: return 0xbf | (this.nr14 & 0x40);
      default:
        throw new RangeError(`Invalid Pulse 1 register address: 0x${address.toString(16)}.`);
    }
  }

  write8(address: number, value: number): void {
    this.assertByte(value);

    switch (address) {
      case NR10_ADDRESS: {
        const wasNegate = (this.nr10 & 0x08) !== 0;
        this.nr10 = value & 0x7f;
        if (wasNegate && (this.nr10 & 0x08) === 0 && this.negateWasUsed) {
          this.enabled = false;
        }
        return;
      }
      case NR11_ADDRESS:
        this.nr11 = value;
        this.lengthCounter = 64 - (value & 0x3f);
        return;
      case NR12_ADDRESS:
        this.nr12 = value;
        if (!this.isDacEnabled()) this.enabled = false;
        return;
      case NR13_ADDRESS:
        this.nr13 = value;
        this.updateFrequencyFromRegisters();
        return;
      case NR14_ADDRESS:
        this.nr14 = value & 0x47;
        this.updateFrequencyFromRegisters();
        if ((value & 0x80) !== 0) this.trigger();
        return;
      default:
        throw new RangeError(`Invalid Pulse 1 register address: 0x${address.toString(16)}.`);
    }
  }

  /** Advance the pulse timer by an integer number of T-cycles. */
  tick(tCycles: number): void {
    this.assertCycles(tCycles);
    if (!this.hasTriggered) return;
    if (tCycles === 0) return;
    const period = this.periodInTCycles();
    const firstEdge = this.timer > 0 ? this.timer : 1;
    if (tCycles < firstEdge) {
      this.timer -= tCycles;
      return;
    }
    const afterFirstEdge = tCycles - firstEdge;
    const edges = 1 + Math.floor(afterFirstEdge / period);
    this.timer = period - (afterFirstEdge % period);
    this.dutyPosition = (this.dutyPosition + edges) & 7;
    this.firstDutyStepMuted = false;
  }

  /** Clock the length counter (frame-sequencer steps 0, 2, 4, and 6). */
  clockLength(): void {
    if ((this.nr14 & 0x40) !== 0 && this.lengthCounter > 0) {
      this.lengthCounter -= 1;
      if (this.lengthCounter === 0) this.enabled = false;
    }
  }

  /** Clock frequency sweep (frame-sequencer steps 2 and 6). */
  clockSweep(): void {
    if (this.sweepTimer > 0) this.sweepTimer -= 1;
    if (this.sweepTimer !== 0) return;

    this.sweepTimer = this.sweepPeriod() || 8;
    if (!this.sweepEnabled || this.sweepPeriod() === 0) return;

    const next = this.calculateSweepFrequency();
    if (next > MAX_FREQUENCY) {
      this.enabled = false;
      return;
    }

    if (this.sweepShift() !== 0) {
      this.frequency = next;
      this.sweepShadowFrequency = next;
      this.nr13 = next & 0xff;
      this.nr14 = (this.nr14 & 0x40) | ((next >>> 8) & 0x07);
      // The DMG performs a second overflow check after applying a sweep.
      if (this.calculateSweepFrequency() > MAX_FREQUENCY) this.enabled = false;
    }
  }

  /** Clock the volume envelope (frame-sequencer step 7). */
  clockEnvelope(): void {
    if (!this.enabled || !this.envelopeRunning) return;

    const period = this.envelopePeriod() || 8;
    if (this.envelopeTimer > 0) this.envelopeTimer -= 1;
    if (this.envelopeTimer !== 0) return;

    this.envelopeTimer = period;
    const increasing = (this.nr12 & 0x08) !== 0;
    if (increasing && this.envelopeVolume < 15) this.envelopeVolume += 1;
    else if (!increasing && this.envelopeVolume > 0) this.envelopeVolume -= 1;
    else this.envelopeRunning = false;
  }

  /** Current 4-bit DAC level; zero means silence. */
  sample(): number {
    return pulseSampleLevel(
      this.enabled,
      this.isDacEnabled(),
      this.firstDutyStepMuted,
      this.nr11,
      this.dutyPosition,
      this.envelopeVolume,
    );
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

  getEnvelopeVolume(): number {
    return this.envelopeVolume;
  }

  powerOff(): void {
    this.nr10 = this.nr11 = this.nr12 = this.nr13 = this.nr14 = 0;
    this.enabled = false; this.frequency = this.timer = this.dutyPosition = 0;
    this.hasTriggered = false; this.firstDutyStepMuted = true;
    this.envelopeVolume = this.envelopeTimer = 0; this.envelopeRunning = false;
    this.sweepShadowFrequency = this.sweepTimer = 0;
    this.sweepEnabled = this.negateWasUsed = false;
  }
  private trigger(): void {
    this.enabled = this.isDacEnabled();
    if (this.lengthCounter === 0) this.lengthCounter = 64;
    // Trigger reloads the upper timer bits but preserves the low two T-cycle phase bits.
    this.timer = this.periodInTCycles() | (this.timer & 0x03);
    if (!this.hasTriggered) this.firstDutyStepMuted = true;
    this.hasTriggered = true;

    this.envelopeVolume = (this.nr12 >>> 4) & 0x0f;
    this.envelopeTimer = this.envelopePeriod() || 8;
    this.envelopeRunning = true;

    this.sweepShadowFrequency = this.frequency;
    this.sweepTimer = this.sweepPeriod() || 8;
    this.sweepEnabled = this.sweepPeriod() !== 0 || this.sweepShift() !== 0;
    this.negateWasUsed = false;
    if (this.sweepShift() !== 0 && this.calculateSweepFrequency() > MAX_FREQUENCY) {
      this.enabled = false;
    }
  }

  private calculateSweepFrequency(): number {
    const delta = this.sweepShadowFrequency >>> this.sweepShift();
    if ((this.nr10 & 0x08) !== 0) {
      this.negateWasUsed = true;
      return this.sweepShadowFrequency - delta;
    }
    return this.sweepShadowFrequency + delta;
  }

  private updateFrequencyFromRegisters(): void {
    this.frequency = ((this.nr14 & 0x07) << 8) | this.nr13;
  }

  private periodInTCycles(): number {
    return pulsePeriodInTCycles(this.frequency);
  }

  private sweepPeriod(): number {
    return (this.nr10 >>> 4) & 0x07;
  }

  private sweepShift(): number {
    return this.nr10 & 0x07;
  }

  private envelopePeriod(): number {
    return pulseEnvelopePeriod(this.nr12);
  }

  isDacEnabled(): boolean {
    return pulseDacEnabled(this.nr12);
  }

  private assertByte(value: number): void {
    assertPulseByte(value, 1);
  }

  private assertCycles(tCycles: number): void {
    assertPulseCycles(tCycles);
  }
}
