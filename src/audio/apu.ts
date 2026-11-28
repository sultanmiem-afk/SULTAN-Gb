import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPulse1 } from "./pulse1";
import { DmgPulse2 } from "./pulse2";
import { DmgWaveChannel } from "./wave-channel";
import { DmgNoiseChannel } from "./noise-channel";
import { DmgApuFrameSequencer } from "./frame-sequencer";

export interface ApuDividerListener {
  addApuFrameSequencerListener(listener: () => void): () => void;
}

/** Channel composition and register routing; global NR50-NR52 and mixing remain out of scope. */
export class DmgApu implements MemoryMappedDevice {
  readonly pulse1 = new DmgPulse1();
  readonly pulse2 = new DmgPulse2();
  readonly wave = new DmgWaveChannel();
  readonly noise = new DmgNoiseChannel();
  readonly frameSequencer = new DmgApuFrameSequencer({
    pulse1: this.pulse1, pulse2: this.pulse2, wave: this.wave, noise: this.noise,
  });

  private readonly mappings = [
    { start: 0xff10, end: 0xff14, device: this.pulse1 },
    { start: 0xff16, end: 0xff19, device: this.pulse2 },
    { start: 0xff1a, end: 0xff1e, device: this.wave },
    { start: 0xff20, end: 0xff23, device: this.noise },
    { start: 0xff30, end: 0xff3f, device: this.wave },
  ] as const;

  constructor(private readonly unimplemented: MemoryMappedDevice) {}

  connectTimer(timer: ApuDividerListener): () => void {
    return timer.addApuFrameSequencerListener(() => this.frameSequencer.clock());
  }

  tick(tCycles: number): void {
    this.pulse1.tick(tCycles);
    this.pulse2.tick(tCycles);
    this.wave.tick(tCycles);
    this.noise.tick(tCycles);
  }

  read8(address: number): number {
    this.assertAddress(address);
    const mapping = this.mappings.find(({ start, end }) => address >= start && address <= end);
    return (mapping?.device ?? this.unimplemented).read8(address);
  }

  write8(address: number, value: number): void {
    this.assertAddress(address);
    this.assertByte(value);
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
