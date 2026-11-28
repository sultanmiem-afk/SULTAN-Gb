import { describe, expect, it } from "vitest";
import { DmgApu } from "../src/audio/apu";
import { DmgTimer, NR14_ADDRESS as TIMER_NR14_UNUSED } from "../src/memory/timer";
import { NR10_ADDRESS, NR12_ADDRESS, NR14_ADDRESS } from "../src/audio/pulse1";
import { NR21_ADDRESS, NR22_ADDRESS, NR24_ADDRESS } from "../src/audio/pulse2";
import { NR30_ADDRESS, NR31_ADDRESS, NR34_ADDRESS, WAVE_RAM_START } from "../src/audio/wave-channel";
import { NR41_ADDRESS, NR42_ADDRESS, NR44_ADDRESS } from "../src/audio/noise-channel";

function makeApu() {
  const timer = new DmgTimer({ request: () => {} });
  const apu = new DmgApu(timer);
  return { timer, apu };
}

describe("Integrated DMG APU core", () => {
  it("routes register reads and writes to all four channel generators", () => {
    const { apu } = makeApu();
    apu.write8(NR10_ADDRESS, 0x11);
    apu.write8(NR12_ADDRESS, 0xf0);
    apu.write8(NR21_ADDRESS, 0x80);
    apu.write8(NR22_ADDRESS, 0xa0);
    apu.write8(NR30_ADDRESS, 0x80);
    apu.write8(NR31_ADDRESS, 0x20);
    apu.write8(NR41_ADDRESS, 0x10);
    apu.write8(NR42_ADDRESS, 0xb0);

    expect(apu.read8(NR10_ADDRESS)).toBe(0x91);
    expect(apu.read8(NR12_ADDRESS)).toBe(0xf0);
    expect(apu.read8(NR21_ADDRESS)).toBe(0xbf);
    expect(apu.read8(NR22_ADDRESS)).toBe(0xa0);
    expect(apu.read8(NR30_ADDRESS)).toBe(0xff);
    expect(apu.read8(NR31_ADDRESS)).toBe(0xff);
    expect(apu.read8(NR41_ADDRESS)).toBe(0xff);
    expect(apu.read8(NR42_ADDRESS)).toBe(0xb0);
  });

  it("routes wave RAM accesses through channel 3", () => {
    const { apu } = makeApu();
    apu.write8(WAVE_RAM_START, 0xab);
    expect(apu.read8(WAVE_RAM_START)).toBe(0xab);
  });

  it("advances all four channel timers through the shared T-cycle tick", () => {
    const { apu } = makeApu();
    apu.write8(NR12_ADDRESS, 0xf0);
    apu.write8(NR14_ADDRESS, 0x87);
    apu.write8(NR22_ADDRESS, 0xf0);
    apu.write8(NR24_ADDRESS, 0x87);
    apu.write8(NR30_ADDRESS, 0x80);
    apu.write8(NR34_ADDRESS, 0x87);
    apu.write8(NR42_ADDRESS, 0xf0);
    apu.write8(NR44_ADDRESS, 0x80);

    apu.tick(4);
    expect(apu.pulse1.isEnabled()).toBe(true);
    expect(apu.pulse2.isEnabled()).toBe(true);
    expect(apu.wave.isEnabled()).toBe(true);
    expect(apu.noise.isEnabled()).toBe(true);
  });

  it("receives DIV-APU falling edges and clocks frame-sequencer length step zero", () => {
    const { timer, apu } = makeApu();
    apu.write8(0xff11, 0x3f); // pulse 1 length = 1
    apu.write8(NR12_ADDRESS, 0xf0);
    apu.write8(NR14_ADDRESS, 0xc0); // trigger + length enable

    expect(apu.getFrameSequencerStep()).toBe(0);
    timer.tick(8191);
    expect(apu.getFrameSequencerStep()).toBe(0);
    expect(apu.pulse1.isEnabled()).toBe(true);

    timer.tick(1);
    expect(apu.getFrameSequencerStep()).toBe(1);
    expect(apu.pulse1.getLengthCounter()).toBe(0);
    expect(apu.pulse1.isEnabled()).toBe(false);
  });

  it("stops receiving divider clocks after dispose", () => {
    const { timer, apu } = makeApu();
    apu.dispose();
    timer.tick(8192);
    expect(apu.getFrameSequencerStep()).toBe(0);
  });

  it("rejects unsupported APU addresses rather than silently inventing behavior", () => {
    const { apu } = makeApu();
    expect(() => apu.read8(0xff24)).toThrow(RangeError);
    expect(() => apu.write8(0xff2f, 0)).toThrow(RangeError);
  });
});
