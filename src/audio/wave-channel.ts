import type { MemoryMappedDevice } from "../memory/memory-device";

export const NR30_ADDRESS = 0xff1a;
export const NR31_ADDRESS = 0xff1b;
export const NR32_ADDRESS = 0xff1c;
export const NR33_ADDRESS = 0xff1d;
export const NR34_ADDRESS = 0xff1e;
export const WAVE_RAM_START = 0xff30;
export const WAVE_RAM_END = 0xff3f;

const MAX_FREQUENCY = 2047;
const WAVE_RAM_SIZE = 16;

/**
 * DMG channel 3: 32-sample, 4-bit programmable wave channel.
 *
 * tick() advances the channel timer in T-cycles. The APU frame sequencer
 * must call clockLength() on frame-sequencer length steps.
 *
 * On DMG, while the channel is active, wave-RAM accesses are redirected to
 * the byte currently being played. Trigger-time wave-RAM corruption behavior
 * is hardware-specific and intentionally not modeled yet.
 */
export class DmgWaveChannel implements MemoryMappedDevice {
  private nr30 = 0;
  private nr32 = 0;
  private nr33 = 0;
  private nr34 = 0;

  private readonly waveRam = new Uint8Array(WAVE_RAM_SIZE);
  private enabled = false;
  private lengthCounter = 0;
  private frequency = 0;
  private timer = 0;
  private samplePosition = 0;

  read8(address: number): number {
    if (address >= WAVE_RAM_START && address <= WAVE_RAM_END) {
      return this.waveRam[this.waveRamAccessIndex(address)];
    }

    switch (address) {
      case NR30_ADDRESS: return 0x7f | (this.nr30 & 0x80);
      case NR31_ADDRESS: return 0xff;
      case NR32_ADDRESS: return 0x9f | (this.nr32 & 0x60);
      case NR33_ADDRESS: return 0xff;
      case NR34_ADDRESS: return 0xbf | (this.nr34 & 0x40);
      default:
        throw new RangeError(`Invalid Wave channel register address: 0x${address.toString(16)}.`);
    }
  }

  write8(address: number, value: number): void {
    this.assertByte(value);

    if (address >= WAVE_RAM_START && address <= WAVE_RAM_END) {
      this.waveRam[this.waveRamAccessIndex(address)] = value;
      return;
    }

    switch (address) {
      case NR30_ADDRESS:
        this.nr30 = value & 0x80;
        if (!this.isDacEnabled()) this.enabled = false;
        return;
      case NR31_ADDRESS:
        this.lengthCounter = 256 - value;
        return;
      case NR32_ADDRESS:
        this.nr32 = value & 0x60;
        return;
      case NR33_ADDRESS:
        this.nr33 = value;
        this.updateFrequencyFromRegisters();
        return;
      case NR34_ADDRESS:
        this.nr34 = value & 0x47;
        this.updateFrequencyFromRegisters();
        if ((value & 0x80) !== 0) this.trigger();
        return;
      default:
        throw new RangeError(`Invalid Wave channel register address: 0x${address.toString(16)}.`);
    }
  }

  /** Advance the wave timer by an integer number of T-cycles. */
  tick(tCycles: number): void {
    this.assertCycles(tCycles);
    if (!this.enabled) return;

    for (let cycle = 0; cycle < tCycles; cycle += 1) {
      if (this.timer > 0) this.timer -= 1;
      if (this.timer === 0) {
        this.timer = this.periodInTCycles();
        this.samplePosition = (this.samplePosition + 1) & 0x1f;
      }
    }
  }

  /** Clock the length counter (frame-sequencer steps 0, 2, 4, and 6). */
  clockLength(): void {
    if ((this.nr34 & 0x40) !== 0 && this.lengthCounter > 0) {
      this.lengthCounter -= 1;
      if (this.lengthCounter === 0) this.enabled = false;
    }
  }

  /** Current 4-bit wave DAC level after NR32 output-level scaling. */
  sample(): number {
    if (!this.enabled || !this.isDacEnabled()) return 0;

    const waveByte = this.waveRam[this.samplePosition >>> 1];
    const nibble = (this.samplePosition & 1) === 0
      ? waveByte >>> 4
      : waveByte & 0x0f;
    const outputLevel = (this.nr32 >>> 5) & 0x03;

    if (outputLevel === 0) return 0;
    return nibble >>> (outputLevel - 1);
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

  getSamplePosition(): number {
    return this.samplePosition;
  }

  private waveRamAccessIndex(address: number): number {
    // While playing, all DMG wave-RAM addresses alias the current sample byte.
    return this.enabled ? this.samplePosition >>> 1 : address - WAVE_RAM_START;
  }

  private trigger(): void {
    this.enabled = this.isDacEnabled();
    if (this.lengthCounter === 0) this.lengthCounter = 256;
    this.timer = this.periodInTCycles();
    this.samplePosition = 0;
  }

  private updateFrequencyFromRegisters(): void {
    this.frequency = ((this.nr34 & 0x07) << 8) | this.nr33;
  }

  private periodInTCycles(): number {
    return (MAX_FREQUENCY - this.frequency + 1) * 2;
  }

  private isDacEnabled(): boolean {
    return (this.nr30 & 0x80) !== 0;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid Wave channel byte: ${value}. Expected 0x00-0xFF.`,
      );
    }
  }

  private assertCycles(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) {
      throw new RangeError(
        `Invalid T-cycle count: ${tCycles}. Expected a non-negative integer.`,
      );
    }
  }
}
