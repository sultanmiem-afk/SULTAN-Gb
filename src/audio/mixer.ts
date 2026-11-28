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

  mix(nr50: number, nr51: number): StereoSample {
    const ch = [this.channels.pulse1, this.channels.pulse2, this.channels.wave, this.channels.noise];
    const dacs = ch.map(channel => channel.isDacEnabled());
    // With every DAC disconnected the analog mixer is disconnected too.
    // Its capacitors retain their previous charge until the DACs reconnect.
    if (!dacs.some(Boolean)) return { left: 0, right: 0 };
    const sources = ch.map((channel, i) => dacs[i] ? 1 - (2 * channel.sample()) / 15 : 0);
    let left = 0;
    let right = 0;
    for (let i = 0; i < 4; i += 1) {
      if ((nr51 & (1 << (i + 4))) !== 0) left += sources[i];
      if ((nr51 & (1 << i)) !== 0) right += sources[i];
    }
    left = (left / 4) * ((((nr50 >>> 4) & 7) + 1) / 8);
    right = (right / 4) * (((nr50 & 7) + 1) / 8);
    const outLeft = left - this.leftCapacitor;
    const outRight = right - this.rightCapacitor;
    this.leftCapacitor = left - outLeft * this.hpfCoefficient;
    this.rightCapacitor = right - outRight * this.hpfCoefficient;
    return { left: outLeft, right: outRight };
  }

  reset(): void {
    this.leftCapacitor = 0;
    this.rightCapacitor = 0;
  }
}
