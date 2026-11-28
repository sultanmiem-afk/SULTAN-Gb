import { describe, expect, it, vi } from "vitest";
import {
  DmgApuFrameSequencer,
  type ApuFrameSequencerChannels,
} from "../src/audio/frame-sequencer";

function makeSequencer() {
  const channels: ApuFrameSequencerChannels = {
    pulse1: {
      clockLength: vi.fn(),
      clockEnvelope: vi.fn(),
      clockSweep: vi.fn(),
    },
    pulse2: {
      clockLength: vi.fn(),
      clockEnvelope: vi.fn(),
    },
    wave: { clockLength: vi.fn() },
    noise: {
      clockLength: vi.fn(),
      clockEnvelope: vi.fn(),
    },
  };
  return { sequencer: new DmgApuFrameSequencer(channels), channels };
}

describe("DMG APU frame sequencer", () => {
  it("starts at step zero and advances through eight steps", () => {
    const { sequencer } = makeSequencer();
    expect(sequencer.getStep()).toBe(0);
    for (let step = 0; step < 8; step += 1) {
      sequencer.clock();
      expect(sequencer.getStep()).toBe((step + 1) & 7);
    }
    expect(sequencer.getStep()).toBe(0);
  });

  it("clocks all four length counters on steps 0, 2, 4, and 6 only", () => {
    const { sequencer, channels } = makeSequencer();
    for (let step = 0; step < 8; step += 1) sequencer.clock();

    for (const channel of [channels.pulse1, channels.pulse2, channels.wave, channels.noise]) {
      expect(channel.clockLength).toHaveBeenCalledTimes(4);
    }
  });

  it("clocks pulse 1 sweep on steps 2 and 6 only", () => {
    const { sequencer, channels } = makeSequencer();
    for (let step = 0; step < 8; step += 1) sequencer.clock();
    expect(channels.pulse1.clockSweep).toHaveBeenCalledTimes(2);
  });

  it("clocks pulse 1, pulse 2, and noise envelopes on step 7 only", () => {
    const { sequencer, channels } = makeSequencer();
    for (let step = 0; step < 7; step += 1) sequencer.clock();
    expect(channels.pulse1.clockEnvelope).not.toHaveBeenCalled();
    expect(channels.pulse2.clockEnvelope).not.toHaveBeenCalled();
    expect(channels.noise.clockEnvelope).not.toHaveBeenCalled();

    sequencer.clock();
    expect(channels.pulse1.clockEnvelope).toHaveBeenCalledTimes(1);
    expect(channels.pulse2.clockEnvelope).toHaveBeenCalledTimes(1);
    expect(channels.noise.clockEnvelope).toHaveBeenCalledTimes(1);
  });

  it("does not clock wave-channel envelope or any sweep except pulse 1", () => {
    const { sequencer, channels } = makeSequencer();
    for (let step = 0; step < 16; step += 1) sequencer.clock();
    expect(channels.pulse1.clockSweep).toHaveBeenCalledTimes(4);
    expect(channels.pulse1.clockEnvelope).toHaveBeenCalledTimes(2);
    expect(channels.pulse2.clockEnvelope).toHaveBeenCalledTimes(2);
    expect(channels.noise.clockEnvelope).toHaveBeenCalledTimes(2);
  });
});
