import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPulse1 } from "./pulse1";
import { DmgPulse2 } from "./pulse2";
import { DmgWaveChannel } from "./wave-channel";
import { DmgNoiseChannel } from "./noise-channel";
import { DmgApuFrameSequencer } from "./frame-sequencer";
import { DmgApuMixer } from "./mixer";

export interface ApuDividerListener {
  addApuFrameSequencerListener(listener: () => void): () => void;
}
export interface DmgApuOptions { readonly sampleRate?: number; }

export const NR50_ADDRESS = 0xff24;
export const NR51_ADDRESS = 0xff25;
export const NR52_ADDRESS = 0xff26;
export const APU_CLOCK_HZ = 4_194_304;

/** DMG sound channels, master control, stereo mixer and sampled output. */
export class DmgApu implements MemoryMappedDevice {
  readonly pulse1 = new DmgPulse1();
  readonly pulse2 = new DmgPulse2();
  readonly wave = new DmgWaveChannel();
  readonly noise = new DmgNoiseChannel();
  readonly frameSequencer = new DmgApuFrameSequencer({
    pulse1: this.pulse1, pulse2: this.pulse2, wave: this.wave, noise: this.noise,
  });
  readonly sampleRate: number;
  private readonly mixer: DmgApuMixer;
  private readonly mappings = [
    { start: 0xff10, end: 0xff14, device: this.pulse1 },
    { start: 0xff16, end: 0xff19, device: this.pulse2 },
    { start: 0xff1a, end: 0xff1e, device: this.wave },
    { start: 0xff20, end: 0xff23, device: this.noise },
    { start: 0xff30, end: 0xff3f, device: this.wave },
  ] as const;
  private powered = false;
  private nr50 = 0;
  private nr51 = 0;
  private samplePhase = 0;
  private sampleBuffer = new Float32Array(4096);
  private sampleLength = 0;
  private readonly mixedSample = { left: 0, right: 0 };

  constructor(private readonly unimplemented: MemoryMappedDevice, options: DmgApuOptions = {}) {
    this.sampleRate = options.sampleRate ?? 44_100;
    this.mixer = new DmgApuMixer({
      pulse1: this.pulse1, pulse2: this.pulse2, wave: this.wave, noise: this.noise,
    }, this.sampleRate);
  }

  connectTimer(timer: ApuDividerListener): () => void {
    return timer.addApuFrameSequencerListener(() => {
      if (this.powered) this.frameSequencer.clock();
    });
  }

  tick(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) {
      throw new RangeError("T-cycle count must be a non-negative integer.");
    }
    // Advance channel timers in chunks ending exactly on audio sample edges.
    // This preserves sample timing while avoiding one JS loop per T-cycle.
    let remaining = tCycles;
    while (remaining > 0) {
      const cyclesToSample = Math.ceil((APU_CLOCK_HZ - this.samplePhase) / this.sampleRate);
      const chunk = Math.min(remaining, cyclesToSample);
      if (this.powered) {
        this.pulse1.tick(chunk);
        this.pulse2.tick(chunk);
        this.wave.tick(chunk);
        this.noise.tick(chunk);
      }
      this.samplePhase += this.sampleRate * chunk;
      remaining -= chunk;
      if (this.samplePhase >= APU_CLOCK_HZ) {
        this.samplePhase -= APU_CLOCK_HZ;
        if (this.powered) this.mixer.mixInto(this.nr50, this.nr51, this.mixedSample);
        else { this.mixedSample.left = 0; this.mixedSample.right = 0; }
        this.appendSample(this.mixedSample.left, this.mixedSample.right);
      }
    }
  }

  /** Drain interleaved stereo samples (L, R, L, R...) as Float32 values. */
  drainSamples(): Float32Array {
    const output = this.sampleBuffer.slice(0, this.sampleLength);
    this.sampleLength = 0;
    return output;
  }

  private appendSample(left: number, right: number): void {
    const required = this.sampleLength + 2;
    if (required > this.sampleBuffer.length) {
      let capacity = this.sampleBuffer.length;
      while (capacity < required) capacity *= 2;
      const expanded = new Float32Array(capacity);
      expanded.set(this.sampleBuffer.subarray(0, this.sampleLength));
      this.sampleBuffer = expanded;
    }
    this.sampleBuffer[this.sampleLength++] = left;
    this.sampleBuffer[this.sampleLength++] = right;
  }

  read8(address: number): number {
    this.assertAddress(address);
    if (address === NR52_ADDRESS) return this.readNr52();
    if (address === NR50_ADDRESS) return this.powered ? this.nr50 : 0;
    if (address === NR51_ADDRESS) return this.powered ? this.nr51 : 0;
    if (!this.powered && address >= 0xff10 && address <= 0xff25) return 0;
    const mapping = this.mappings.find(({ start, end }) => address >= start && address <= end);
    return (mapping?.device ?? this.unimplemented).read8(address);
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
    if (address === NR52_ADDRESS) {
      this.setPower((value & 0x80) !== 0);
      return;
    }
    // Wave RAM remains accessible while the APU is powered down.
    if (address >= 0xff30) {
      this.routeChannelWrite(address, value);
      return;
    }
    if (!this.powered) {
      // On DMG, length counters remain writable while the APU is off.
      if (address === 0xff11 || address === 0xff16 || address === 0xff1b || address === 0xff20) {
        this.routeChannelWrite(address, value);
      }
      return;
    }
    if (address === NR50_ADDRESS) { this.nr50 = value; return; }
    if (address === NR51_ADDRESS) { this.nr51 = value; return; }
    if (address >= 0xff27 && address <= 0xff2f) return;
    this.routeChannelWrite(address, value);
  }

  isPowered(): boolean { return this.powered; }
  getChannelStatus(): readonly [boolean, boolean, boolean, boolean] {
    return [this.pulse1.isEnabled(), this.pulse2.isEnabled(), this.wave.isEnabled(), this.noise.isEnabled()];
  }

  private setPower(on: boolean): void {
    if (on === this.powered) return;
    this.powered = on;
    if (!on) {
      this.nr50 = 0; this.nr51 = 0;
      this.pulse1.powerOff(); this.pulse2.powerOff();
      this.wave.powerOff(); this.noise.powerOff();
      this.frameSequencer.reset(); this.mixer.reset();
      this.samplePhase = 0; this.sampleLength = 0;
    } else {
      this.wave.clearSampleBuffer();
      this.frameSequencer.reset();
    }
  }

  private readNr52(): number {
    const [a, b, c, d] = this.getChannelStatus();
    return 0x70 | (this.powered ? 0x80 : 0)
      | (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
  }

  private routeChannelWrite(address: number, value: number): void {
    const mapping = this.mappings.find(({ start, end }) => address >= start && address <= end);
    (mapping?.device ?? this.unimplemented).write8(address, value);
  }

  private assertAddress(address: number): void {
    if (!Number.isInteger(address) || address < 0xff10 || address > 0xff3f) {
      throw new RangeError(`Invalid APU address: 0x${address.toString(16)}. Expected FF10-FF3F.`);
    }
  }
  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(`Invalid APU byte: ${value}. Expected 0x00-0xFF.`);
    }
  }
}
