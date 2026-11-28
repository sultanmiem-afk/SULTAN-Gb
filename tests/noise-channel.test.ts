import { describe, expect, it } from "vitest";
import {
  DmgNoiseChannel,
  NR41_ADDRESS,
  NR42_ADDRESS,
  NR43_ADDRESS,
  NR44_ADDRESS,
} from "../src/audio/noise-channel";

function makeNoise(nr43 = 0x00) {
  const noise = new DmgNoiseChannel();
  noise.write8(NR42_ADDRESS, 0xf0);
  noise.write8(NR43_ADDRESS, nr43);
  noise.write8(NR44_ADDRESS, 0x80);
  return noise;
}

describe("DMG Noise channel registers", () => {
  it("returns the expected register read masks", () => {
    const noise = new DmgNoiseChannel();
    expect(noise.read8(NR41_ADDRESS)).toBe(0xff);
    expect(noise.read8(NR42_ADDRESS)).toBe(0);
    expect(noise.read8(NR43_ADDRESS)).toBe(0);
    expect(noise.read8(NR44_ADDRESS)).toBe(0xbf);
  });

  it("stores envelope, polynomial counter, and length configuration", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR41_ADDRESS, 0x15);
    noise.write8(NR42_ADDRESS, 0xa9);
    noise.write8(NR43_ADDRESS, 0xb5);
    noise.write8(NR44_ADDRESS, 0x40);
    expect(noise.read8(NR42_ADDRESS)).toBe(0xa9);
    expect(noise.read8(NR43_ADDRESS)).toBe(0xb5);
    expect(noise.read8(NR44_ADDRESS)).toBe(0xff);
    expect(noise.getLengthCounter()).toBe(43);
  });

  it("rejects invalid addresses and byte values", () => {
    const noise = new DmgNoiseChannel();
    expect(() => noise.read8(0xff24)).toThrow(RangeError);
    expect(() => noise.write8(0xff1f, 0)).toThrow(RangeError);
    expect(() => noise.write8(NR42_ADDRESS, 256)).toThrow(RangeError);
    expect(() => noise.write8(NR43_ADDRESS, -1)).toThrow(RangeError);
  });
});

describe("DMG Noise channel timer and LFSR", () => {
  it("uses the documented divisor table", () => {
    const noise = new DmgNoiseChannel();
    const periods = [8, 16, 32, 48, 64, 80, 96, 112];
    for (let code = 0; code < 8; code += 1) {
      noise.write8(NR43_ADDRESS, code);
      expect(noise.getTimerPeriod()).toBe(periods[code]);
    }
  });

  it("applies the clock shift to the divisor period", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR43_ADDRESS, 0x31);
    expect(noise.getTimerPeriod()).toBe(128);
    noise.write8(NR43_ADDRESS, 0xf7);
    expect(noise.getTimerPeriod()).toBe(0);
  });

  it("starts from the all-ones 15-bit LFSR state on trigger", () => {
    const noise = makeNoise();
    expect(noise.getLfsr()).toBe(0x7fff);
    expect(noise.getTimerPeriod()).toBe(8);
  });

  it("clocks the 15-bit LFSR after exactly one timer period", () => {
    const noise = makeNoise();
    noise.tick(7);
    expect(noise.getLfsr()).toBe(0x7fff);
    noise.tick(1);
    expect(noise.getLfsr()).toBe(0x3fff);
  });

  it("updates bit 6 as well as bit 14 in 7-bit mode", () => {
    const noise = makeNoise(0x08);
    noise.tick(8);
    expect(noise.getLfsr()).toBe(0x3fbf);
  });

  it("does not advance the LFSR until triggered or while disabled", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR42_ADDRESS, 0xf0);
    noise.tick(100);
    expect(noise.getLfsr()).toBe(0x7fff);
    noise.write8(NR44_ADDRESS, 0x80);
    noise.write8(NR42_ADDRESS, 0);
    noise.tick(100);
    expect(noise.getLfsr()).toBe(0x7fff);
    expect(noise.isEnabled()).toBe(false);
  });

  it("resets the LFSR and timer on retrigger", () => {
    const noise = makeNoise();
    noise.tick(24);
    expect(noise.getLfsr()).not.toBe(0x7fff);
    noise.write8(NR44_ADDRESS, 0x80);
    expect(noise.getLfsr()).toBe(0x7fff);
    expect(noise.getTimerPeriod()).toBe(8);
  });


  it("does not clock the LFSR when NR43 clock shift is 14 or 15", () => {
    const noise = makeNoise(0xe0);
    expect(noise.getTimerPeriod()).toBe(0);
    noise.tick(4_000_000);
    expect(noise.getLfsr()).toBe(0x7fff);

    noise.write8(NR43_ADDRESS, 0xf0);
    noise.tick(4_000_000);
    expect(noise.getLfsr()).toBe(0x7fff);
  });


  it("uses a new NR43 period on the next timer reload without resetting the current countdown", () => {
    const noise = makeNoise(0x00);
    noise.tick(4);
    noise.write8(NR43_ADDRESS, 0x01);
    noise.tick(3);
    expect(noise.getLfsr()).toBe(0x7fff);
    noise.tick(1);
    expect(noise.getLfsr()).toBe(0x3fff);

    noise.tick(15);
    expect(noise.getLfsr()).toBe(0x3fff);
    noise.tick(1);
    expect(noise.getLfsr()).not.toBe(0x3fff);
  });

  it("stops LFSR clocks immediately when NR43 changes to shift 14", () => {
    const noise = makeNoise(0x00);
    noise.tick(4);
    noise.write8(NR43_ADDRESS, 0xe0);
    noise.tick(100_000);
    expect(noise.getLfsr()).toBe(0x7fff);

    noise.write8(NR43_ADDRESS, 0x00);
    noise.tick(8);
    expect(noise.getLfsr()).toBe(0x3fff);
  });

  it("keeps the LFSR locked when switching to 7-bit mode with seven zero bits", () => {
    const noise = makeNoise(0x00);
    noise.tick(8 * 15);
    expect(noise.getLfsr() & 0x7f).toBe(0);

    noise.write8(NR43_ADDRESS, 0x08);
    noise.tick(8 * 100);
    expect(noise.getLfsr() & 0x7f).toBe(0);
  });

  it("produces identical LFSR state for split and combined tick calls", () => {
    const combined = makeNoise(0x23);
    const split = makeNoise(0x23);
    combined.tick(1000);
    split.tick(123);
    split.tick(456);
    split.tick(421);
    expect(split.getLfsr()).toBe(combined.getLfsr());
  });
});

describe("DMG Noise channel envelope, DAC, and length", () => {
  it("loads initial volume on trigger and outputs the envelope volume when LFSR bit 0 is zero", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR42_ADDRESS, 0xa0);
    noise.write8(NR43_ADDRESS, 0);
    noise.write8(NR44_ADDRESS, 0x80);
    expect(noise.getEnvelopeVolume()).toBe(10);
    expect(noise.sample()).toBe(0);
    noise.tick(8 * 15);
    expect(noise.getLfsr() & 1).toBe(0);
    expect(noise.sample()).toBe(10);
  });

  it("applies envelope increase and decrease steps", () => {
    const increasing = new DmgNoiseChannel();
    increasing.write8(NR42_ADDRESS, 0x19);
    increasing.write8(NR44_ADDRESS, 0x80);
    increasing.clockEnvelope();
    expect(increasing.getEnvelopeVolume()).toBe(2);

    const decreasing = new DmgNoiseChannel();
    decreasing.write8(NR42_ADDRESS, 0xa1);
    decreasing.write8(NR44_ADDRESS, 0x80);
    decreasing.clockEnvelope();
    expect(decreasing.getEnvelopeVolume()).toBe(9);
  });

  it("uses envelope period zero as eight frame-sequencer clocks", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR42_ADDRESS, 0xa0);
    noise.write8(NR44_ADDRESS, 0x80);
    for (let i = 0; i < 7; i += 1) noise.clockEnvelope();
    expect(noise.getEnvelopeVolume()).toBe(10);
    noise.clockEnvelope();
    expect(noise.getEnvelopeVolume()).toBe(9);
  });


  it("does not disable the channel when the envelope reaches zero", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR42_ADDRESS, 0x11);
    noise.write8(NR44_ADDRESS, 0x80);
    for (let i = 0; i < 8; i += 1) noise.clockEnvelope();
    expect(noise.getEnvelopeVolume()).toBe(0);
    expect(noise.isEnabled()).toBe(true);
  });

  it("does not disable the channel when the envelope reaches fifteen", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR42_ADDRESS, 0xf9);
    noise.write8(NR44_ADDRESS, 0x80);
    for (let i = 0; i < 8; i += 1) noise.clockEnvelope();
    expect(noise.getEnvelopeVolume()).toBe(15);
    expect(noise.isEnabled()).toBe(true);
  });


  it("stops envelope updates after reaching the volume boundary", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR42_ADDRESS, 0x19); // volume 1, increase, period 1
    noise.write8(NR44_ADDRESS, 0x80);
    for (let i = 0; i < 20; i += 1) noise.clockEnvelope();
    expect(noise.getEnvelopeVolume()).toBe(15);
    noise.write8(NR42_ADDRESS, 0x11); // change period only; no restart
    for (let i = 0; i < 20; i += 1) noise.clockEnvelope();
    expect(noise.getEnvelopeVolume()).toBe(15);
  });

  it("disables the channel when the DAC is disabled", () => {
    const noise = makeNoise();
    noise.write8(NR42_ADDRESS, 0x07);
    expect(noise.isEnabled()).toBe(false);
    expect(noise.sample()).toBe(0);
  });

  it("reloads a zero length counter to 64 on trigger", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR41_ADDRESS, 0x3f);
    noise.write8(NR42_ADDRESS, 0xf0);
    noise.write8(NR44_ADDRESS, 0xc0);
    noise.clockLength();
    expect(noise.getLengthCounter()).toBe(0);
    noise.write8(NR44_ADDRESS, 0x80);
    expect(noise.getLengthCounter()).toBe(64);
  });

  it("expires enabled length and disables the channel", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR41_ADDRESS, 0x3f);
    noise.write8(NR42_ADDRESS, 0xf0);
    noise.write8(NR44_ADDRESS, 0xc0);
    noise.clockLength();
    expect(noise.getLengthCounter()).toBe(0);
    expect(noise.isEnabled()).toBe(false);
  });

  it("does not decrement length when length enable is clear", () => {
    const noise = new DmgNoiseChannel();
    noise.write8(NR41_ADDRESS, 0x3e);
    noise.write8(NR42_ADDRESS, 0xf0);
    noise.write8(NR44_ADDRESS, 0x80);
    noise.clockLength();
    expect(noise.getLengthCounter()).toBe(2);
  });

  it("rejects invalid cycle counts", () => {
    const noise = new DmgNoiseChannel();
    expect(() => noise.tick(-1)).toThrow(RangeError);
    expect(() => noise.tick(1.5)).toThrow(RangeError);
  });
});
