import { describe, expect, it } from "vitest";
import {
  DmgPulse2,
  NR21_ADDRESS,
  NR22_ADDRESS,
  NR23_ADDRESS,
  NR24_ADDRESS,
} from "../src/audio/pulse2";

function makePulse() {
  const pulse = new DmgPulse2();
  pulse.write8(NR22_ADDRESS, 0xf0);
  pulse.write8(NR21_ADDRESS, 0x80);
  pulse.write8(NR23_ADDRESS, 0x00);
  pulse.write8(NR24_ADDRESS, 0x80);
  return pulse;
}

describe("DMG Pulse 2 register behavior", () => {
  it("returns hardware-style masks for NR21-NR24", () => {
    const pulse = new DmgPulse2();
    expect(pulse.read8(NR21_ADDRESS)).toBe(0x3f);
    expect(pulse.read8(NR22_ADDRESS)).toBe(0);
    expect(pulse.read8(NR23_ADDRESS)).toBe(0xff);
    expect(pulse.read8(NR24_ADDRESS)).toBe(0xbf);
  });

  it("stores duty, envelope, length, and frequency configuration", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0xc5);
    pulse.write8(NR22_ADDRESS, 0xa3);
    pulse.write8(NR23_ADDRESS, 0x34);
    pulse.write8(NR24_ADDRESS, 0x42);
    expect(pulse.read8(NR21_ADDRESS)).toBe(0xff);
    expect(pulse.read8(NR22_ADDRESS)).toBe(0xa3);
    expect(pulse.read8(NR24_ADDRESS)).toBe(0xff);
    expect(pulse.getFrequency()).toBe(0x234);
    expect(pulse.getLengthCounter()).toBe(59);
  });

  it("rejects invalid addresses and byte values", () => {
    const pulse = new DmgPulse2();
    expect(() => pulse.read8(0xff15)).toThrow(RangeError);
    expect(() => pulse.write8(0xff1a, 0)).toThrow(RangeError);
    expect(() => pulse.write8(NR22_ADDRESS, 256)).toThrow(RangeError);
  });
});

describe("DMG Pulse 2 channel", () => {
  it("stays silent until triggered and disables when its DAC is off", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR22_ADDRESS, 0xf0);
    expect(pulse.sample()).toBe(0);
    pulse.write8(NR24_ADDRESS, 0x80);
    expect(pulse.isEnabled()).toBe(true);
    pulse.write8(NR22_ADDRESS, 0);
    expect(pulse.isEnabled()).toBe(false);
    expect(pulse.sample()).toBe(0);
  });

  it("loads initial envelope volume on trigger", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0x80);
    pulse.write8(NR22_ADDRESS, 0xa0);
    pulse.write8(NR24_ADDRESS, 0x80);
    expect(pulse.sample()).toBe(10);
  });

  it("advances duty position after the selected frequency period", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0x40);
    pulse.write8(NR22_ADDRESS, 0xf0);
    pulse.write8(NR23_ADDRESS, 0xff);
    pulse.write8(NR24_ADDRESS, 0x87);
    expect(pulse.sample()).toBe(15);
    pulse.tick(3);
    expect(pulse.sample()).toBe(15);
    pulse.tick(1);
    expect(pulse.sample()).toBe(0);
  });

  it("decrements and expires enabled length", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0x3f);
    pulse.write8(NR22_ADDRESS, 0xf0);
    pulse.write8(NR24_ADDRESS, 0xc0);
    expect(pulse.isEnabled()).toBe(true);
    pulse.clockLength();
    expect(pulse.getLengthCounter()).toBe(0);
    expect(pulse.isEnabled()).toBe(false);
  });

  it("does not decrement length when length control is disabled", () => {
    const pulse = makePulse();
    const before = pulse.getLengthCounter();
    pulse.clockLength();
    expect(pulse.getLengthCounter()).toBe(before);
  });

  it("reloads an exhausted length counter to 64 on trigger", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0x3f);
    pulse.write8(NR22_ADDRESS, 0xf0);
    pulse.write8(NR24_ADDRESS, 0xc0);
    pulse.clockLength();
    expect(pulse.getLengthCounter()).toBe(0);
    pulse.write8(NR24_ADDRESS, 0x80);
    expect(pulse.getLengthCounter()).toBe(64);
  });

  it("clocks the volume envelope upward", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0x80);
    pulse.write8(NR22_ADDRESS, 0x99);
    pulse.write8(NR24_ADDRESS, 0x80);
    pulse.clockEnvelope();
    expect(pulse.sample()).toBe(10);
  });

  it("clocks the volume envelope downward", () => {
    const pulse = new DmgPulse2();
    pulse.write8(NR21_ADDRESS, 0x80);
    pulse.write8(NR22_ADDRESS, 0xa1);
    pulse.write8(NR24_ADDRESS, 0x80);
    pulse.clockEnvelope();
    expect(pulse.sample()).toBe(9);
  });

  it("does not sweep or modify frequency during envelope/length clocks", () => {
    const pulse = makePulse();
    const frequency = pulse.getFrequency();
    pulse.clockLength();
    pulse.clockEnvelope();
    expect(pulse.getFrequency()).toBe(frequency);
  });

  it("rejects invalid cycle counts", () => {
    const pulse = new DmgPulse2();
    expect(() => pulse.tick(-1)).toThrow(RangeError);
    expect(() => pulse.tick(2.5)).toThrow(RangeError);
  });
});
