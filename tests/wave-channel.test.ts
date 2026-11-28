import { describe, expect, it } from "vitest";
import {
  DmgWaveChannel,
  NR30_ADDRESS,
  NR31_ADDRESS,
  NR32_ADDRESS,
  NR33_ADDRESS,
  NR34_ADDRESS,
  WAVE_RAM_END,
  WAVE_RAM_START,
} from "../src/audio/wave-channel";

function makeWave() {
  const wave = new DmgWaveChannel();
  wave.write8(NR30_ADDRESS, 0x80);
  wave.write8(NR32_ADDRESS, 0x20);
  wave.write8(NR33_ADDRESS, 0xff);
  wave.write8(NR34_ADDRESS, 0x87);
  return wave;
}

describe("DMG Wave channel registers", () => {
  it("returns hardware-style masks for NR30-NR34", () => {
    const wave = new DmgWaveChannel();
    expect(wave.read8(NR30_ADDRESS)).toBe(0x7f);
    expect(wave.read8(NR31_ADDRESS)).toBe(0xff);
    expect(wave.read8(NR32_ADDRESS)).toBe(0x9f);
    expect(wave.read8(NR33_ADDRESS)).toBe(0xff);
    expect(wave.read8(NR34_ADDRESS)).toBe(0xbf);
  });

  it("stores DAC, output level, length, and frequency configuration", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR31_ADDRESS, 0x55);
    wave.write8(NR32_ADDRESS, 0x60);
    wave.write8(NR33_ADDRESS, 0x34);
    wave.write8(NR34_ADDRESS, 0x42);
    expect(wave.read8(NR30_ADDRESS)).toBe(0xff);
    expect(wave.read8(NR32_ADDRESS)).toBe(0xff);
    expect(wave.read8(NR34_ADDRESS)).toBe(0xff);
    expect(wave.getFrequency()).toBe(0x234);
    expect(wave.getLengthCounter()).toBe(171);
  });

  it("rejects invalid register addresses and byte values", () => {
    const wave = new DmgWaveChannel();
    expect(() => wave.read8(0xff20)).toThrow(RangeError);
    expect(() => wave.write8(0xff2f, 0)).toThrow(RangeError);
    expect(() => wave.write8(NR30_ADDRESS, 256)).toThrow(RangeError);
  });
});

describe("DMG Wave RAM", () => {
  it("stores all sixteen wave RAM bytes", () => {
    const wave = new DmgWaveChannel();
    for (let address = WAVE_RAM_START; address <= WAVE_RAM_END; address += 1) {
      wave.write8(address, address & 0xff);
      expect(wave.read8(address)).toBe(address & 0xff);
    }
  });


  it("aliases active Wave RAM reads to the byte currently being played", () => {
    const wave = new DmgWaveChannel();
    wave.write8(WAVE_RAM_START, 0x12);
    wave.write8(WAVE_RAM_START + 1, 0xab);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    wave.tick(2);
    expect(wave.read8(WAVE_RAM_START + 15)).toBe(0x12);
    wave.tick(2);
    expect(wave.read8(WAVE_RAM_START)).toBe(0xab);
  });

  it("aliases active Wave RAM writes to the currently played byte", () => {
    const wave = new DmgWaveChannel();
    wave.write8(WAVE_RAM_START, 0x12);
    wave.write8(WAVE_RAM_START + 1, 0xab);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    wave.tick(2);
    wave.write8(WAVE_RAM_END, 0x56);
    expect(wave.read8(WAVE_RAM_START)).toBe(0x56);
    wave.write8(NR30_ADDRESS, 0);
    expect(wave.read8(WAVE_RAM_START)).toBe(0x56);
    expect(wave.read8(WAVE_RAM_START + 1)).toBe(0xab);
  });


  it("returns 0xFF and ignores writes outside the DMG access window", () => {
    const wave = new DmgWaveChannel();
    wave.write8(WAVE_RAM_START, 0x12);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0x00);
    wave.write8(NR34_ADDRESS, 0x80);
    wave.tick(4096);
    expect(wave.read8(WAVE_RAM_END)).toBe(0x12);
    wave.tick(3);
    expect(wave.read8(WAVE_RAM_START)).toBe(0xff);
    wave.write8(WAVE_RAM_START, 0x99);
    wave.write8(NR30_ADDRESS, 0);
    expect(wave.read8(WAVE_RAM_START)).toBe(0x12);
  });

  it("copies the currently fetched byte to wave RAM byte zero on early retrigger", () => {
    const wave = new DmgWaveChannel();
    for (let i = 0; i < 16; i += 1) wave.write8(WAVE_RAM_START + i, 0x10 + i);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    wave.tick(12); // sample index 6 => wave RAM byte 3
    wave.write8(NR34_ADDRESS, 0x87);
    wave.write8(NR30_ADDRESS, 0);
    expect(wave.read8(WAVE_RAM_START)).toBe(0x13);
    expect(wave.read8(WAVE_RAM_START + 1)).toBe(0x11);
  });

  it("copies the aligned four-byte block to the start of wave RAM on late retrigger", () => {
    const wave = new DmgWaveChannel();
    for (let i = 0; i < 16; i += 1) wave.write8(WAVE_RAM_START + i, 0x20 + i);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    wave.tick(36); // sample index 18 => wave RAM byte 9, block 8..11
    wave.write8(NR34_ADDRESS, 0x87);
    wave.write8(NR30_ADDRESS, 0);
    expect(Array.from({ length: 4 }, (_, i) => wave.read8(WAVE_RAM_START + i)))
      .toEqual([0x28, 0x29, 0x2a, 0x2b]);
    expect(wave.read8(WAVE_RAM_START + 8)).toBe(0x28);
  });

  it("does not corrupt wave RAM when retriggered outside the fetch window", () => {
    const wave = new DmgWaveChannel();
    for (let i = 0; i < 16; i += 1) wave.write8(WAVE_RAM_START + i, 0x30 + i);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0x00);
    wave.write8(NR34_ADDRESS, 0x80);
    wave.tick(4096);
    wave.tick(3);
    wave.write8(NR34_ADDRESS, 0x80);
    wave.write8(NR30_ADDRESS, 0);
    expect(Array.from({ length: 16 }, (_, i) => wave.read8(WAVE_RAM_START + i)))
      .toEqual(Array.from({ length: 16 }, (_, i) => 0x30 + i));
  });

  it("rejects invalid wave RAM bytes", () => {
    const wave = new DmgWaveChannel();
    expect(() => wave.write8(WAVE_RAM_START, -1)).toThrow(RangeError);
    expect(() => wave.write8(WAVE_RAM_END, 1.5)).toThrow(RangeError);
  });
});

describe("DMG Wave channel playback", () => {
  it("stays silent until triggered and when the DAC is disabled", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR32_ADDRESS, 0x20);
    expect(wave.sample()).toBe(0);
    wave.write8(NR34_ADDRESS, 0x80);
    expect(wave.isEnabled()).toBe(true);
    wave.write8(NR30_ADDRESS, 0);
    expect(wave.isEnabled()).toBe(false);
    expect(wave.sample()).toBe(0);
  });

  it("uses the previous sample buffer at trigger, then fetches sample index one first", () => {
    const wave = new DmgWaveChannel();
    wave.write8(WAVE_RAM_START, 0xab);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR32_ADDRESS, 0x20);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    expect(wave.sample()).toBe(0); // power-on buffer is initially zero
    expect(wave.getSamplePosition()).toBe(0);
    wave.tick(2);
    expect(wave.sample()).toBe(11); // sample #0 is skipped; low nibble is fetched
    expect(wave.getSamplePosition()).toBe(1);
    wave.tick(2);
    expect(wave.getSamplePosition()).toBe(2);
  });

  it("retains the last buffered sample across trigger until the next fetch", () => {
    const wave = new DmgWaveChannel();
    wave.write8(WAVE_RAM_START, 0xab);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR32_ADDRESS, 0x20);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    wave.tick(2);
    expect(wave.sample()).toBe(11);
    wave.write8(NR34_ADDRESS, 0x87);
    expect(wave.sample()).toBe(11);
  });

  it("clears the sample buffer when explicitly powered on", () => {
    const wave = new DmgWaveChannel();
    wave.write8(WAVE_RAM_START, 0xab);
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR32_ADDRESS, 0x20);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    wave.tick(2);
    expect(wave.sample()).toBe(11);
    wave.clearSampleBuffer();
    expect(wave.sample()).toBe(0);
  });

  it("applies all four output-level settings", () => {
    for (const [level, expected] of [[0, 0], [1, 10], [2, 5], [3, 2]] as const) {
      const wave = new DmgWaveChannel();
      wave.write8(WAVE_RAM_START, 0x0a);
      wave.write8(NR30_ADDRESS, 0x80);
      wave.write8(NR32_ADDRESS, level << 5);
      wave.write8(NR33_ADDRESS, 0xff);
      wave.write8(NR34_ADDRESS, 0x87);
      wave.tick(2);
      expect(wave.sample()).toBe(expected);
    }
  });

  it("uses a two-T-cycle timer at maximum frequency", () => {
    const wave = makeWave();
    wave.write8(WAVE_RAM_START, 0xab);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x87);
    expect(wave.getSamplePosition()).toBe(0);
    wave.tick(1);
    expect(wave.getSamplePosition()).toBe(0);
    wave.tick(1);
    expect(wave.getSamplePosition()).toBe(1);
  });

  it("wraps the 32-sample position", () => {
    const wave = makeWave();
    for (let step = 0; step < 32; step += 1) wave.tick(2);
    expect(wave.getSamplePosition()).toBe(0);
  });

  it("reloads an exhausted length counter to 256 on trigger", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR31_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0xc0);
    wave.clockLength();
    expect(wave.getLengthCounter()).toBe(0);
    wave.write8(NR34_ADDRESS, 0x80);
    expect(wave.getLengthCounter()).toBe(256);
  });

  it("expires enabled length and disables the channel", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR31_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0xc0);
    expect(wave.isEnabled()).toBe(true);
    wave.clockLength();
    expect(wave.getLengthCounter()).toBe(0);
    expect(wave.isEnabled()).toBe(false);
  });


  it("uses the full 4096-T-cycle period at frequency zero", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR32_ADDRESS, 0x20);
    wave.write8(NR33_ADDRESS, 0x00);
    wave.write8(NR34_ADDRESS, 0x80);
    wave.tick(4095);
    expect(wave.getSamplePosition()).toBe(0);
    wave.tick(1);
    expect(wave.getSamplePosition()).toBe(1);
  });

  it("does not advance while disabled, even when ticking many cycles", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR33_ADDRESS, 0xff);
    wave.write8(NR34_ADDRESS, 0x80);
    wave.write8(NR30_ADDRESS, 0);
    wave.tick(10000);
    expect(wave.getSamplePosition()).toBe(0);
    expect(wave.isEnabled()).toBe(false);
  });

  it("does not enable on trigger when the Wave DAC is off", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR34_ADDRESS, 0x80);
    expect(wave.isEnabled()).toBe(false);
    expect(wave.sample()).toBe(0);
  });

  it("does not decrement length when the length-enable bit is clear", () => {
    const wave = new DmgWaveChannel();
    wave.write8(NR30_ADDRESS, 0x80);
    wave.write8(NR31_ADDRESS, 0xfe);
    wave.write8(NR34_ADDRESS, 0x80);
    wave.clockLength();
    expect(wave.getLengthCounter()).toBe(2);
    expect(wave.isEnabled()).toBe(true);
  });

  it("resets the sample position when retriggered", () => {
    const wave = makeWave();
    wave.tick(4);
    expect(wave.getSamplePosition()).toBe(2);
    wave.write8(NR34_ADDRESS, 0x87);
    expect(wave.getSamplePosition()).toBe(0);
  });

  it("produces the same position for combined and split tick calls", () => {
    const combined = makeWave();
    const split = makeWave();
    combined.tick(1000);
    split.tick(137);
    split.tick(263);
    split.tick(600);
    expect(split.getSamplePosition()).toBe(combined.getSamplePosition());
  });

  it("rejects invalid T-cycle counts", () => {
    const wave = new DmgWaveChannel();
    expect(() => wave.tick(-1)).toThrow(RangeError);
    expect(() => wave.tick(1.5)).toThrow(RangeError);
  });
});
