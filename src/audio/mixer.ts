import type { DmgPulse1 } from "./pulse1";
import type { DmgPulse2 } from "./pulse2";
import type { DmgWaveChannel } from "./wave-channel";
import type { DmgNoiseChannel } from "./noise-channel";

export interface StereoSample { readonly left: number; readonly right: number; }
export interface ApuMixerChannels {
  readonly pulse1: DmgPulse1;
  readonly pulse2: DmgPulse2;
  readonly wave: DmgWaveChannel;
  readonly noise: DmgNoiseChannel;
}

/** DMG DAC conversion, NR51 stereo routing, NR50 gain and per-side high-pass filtering. */
export class DmgApuMixer {
  private leftCapacitor = 0;
  private rightCapacitor = 0;
  private readonly hpfCoefficient: number;

  constructor(private readonly channels: ApuMixerChannels, sampleRate: number) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0 || sampleRate > 4_194_304) {
      throw new RangeError("Sample rate must be between 1 and 4194304 Hz.");
    }
    this.hpfCoefficient = Math.pow(0.999958, 4_194_304 / sampleRate);
  }

  /** Mix into a caller-owned object to avoid per-sample temporary arrays/objects. */
  mixInto(nr50: number, nr51: number, output: { left: number; right: number }): void {
    const p1 = this.channels.pulse1;
    const p2 = this.channels.pulse2;
    const wave = this.channels.wave;
    const noise = this.channels.noise;
    const p1Dac = p1.isDacEnabled();
    const p2Dac = p2.isDacEnabled();
    const waveDac = wave.isDacEnabled();
    const noiseDac = noise.isDacEnabled();
    if (!p1Dac && !p2Dac && !waveDac && !noiseDac) {
      output.left = 0;
      output.right = 0;
      return;
    }

    const s1 = p1Dac ? 1 - (2 * p1.sample()) / 15 : 0;
    const s2 = p2Dac ? 1 - (2 * p2.sample()) / 15 : 0;
    const s3 = waveDac ? 1 - (2 * wave.sample()) / 15 : 0;
    const s4 = noiseDac ? 1 - (2 * noise.sample()) / 15 : 0;
    let left = 0;
    let right = 0;
    if ((nr51 & 0x10) !== 0) left += s1;
    if ((nr51 & 0x20) !== 0) left += s2;
    if ((nr51 & 0x40) !== 0) left += s3;
    if ((nr51 & 0x80) !== 0) left += s4;
    if ((nr51 & 0x01) !== 0) right += s1;
    if ((nr51 & 0x02) !== 0) right += s2;
    if ((nr51 & 0x04) !== 0) right += s3;
    if ((nr51 & 0x08) !== 0) right += s4;
    left = (left / 4) * ((((nr50 >>> 4) & 7) + 1) / 8);
    right = (right / 4) * (((nr50 & 7) + 1) / 8);
    const outLeft = left - this.leftCapacitor;
    const outRight = right - this.rightCapacitor;
    this.leftCapacitor = left - outLeft * this.hpfCoefficient;
    this.rightCapacitor = right - outRight * this.hpfCoefficient;
    output.left = outLeft;
    output.right = outRight;
  }

  mix(nr50: number, nr51: number): StereoSample {
    const output = { left: 0, right: 0 };
    this.mixInto(nr50, nr51, output);
    return output;
  }

  reset(): void {
    this.leftCapacitor = 0;
    this.rightCapacitor = 0;
  }
}
