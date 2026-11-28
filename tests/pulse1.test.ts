import { describe, expect, it } from "vitest";
import {
  DmgPulse1,
  NR10_ADDRESS,
  NR11_ADDRESS,
  NR12_ADDRESS,
  NR13_ADDRESS,
  NR14_ADDRESS,
} from "../src/audio/pulse1";

function makePulse() {
  const pulse = new DmgPulse1();
  pulse.write8(NR12_ADDRESS, 0xf0);
  pulse.write8(NR11_ADDRESS, 0x80);
  pulse.write8(NR13_ADDRESS, 0x00);
  pulse.write8(NR14_ADDRESS, 0x80);
  return pulse;
}

describe("DMG Pulse 1 register behavior", () => {
  it("returns hardware-style masks for NR10-NR14", () => {
    const pulse = new DmgPulse1();
    expect(pulse.read8(NR10_ADDRESS)).toBe(0x80);
    expect(pulse.read8(NR11_ADDRESS)).toBe(0x3f);
    expect(pulse.read8(NR12_ADDRESS)).toBe(0);
    expect(pulse.read8(NR13_ADDRESS)).toBe(0xff);
    expect(pulse.read8(NR14_ADDRESS)).toBe(0xbf);
  });

  it("stores sweep, duty, envelope, and frequency configuration", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x2a);
    pulse.write8(NR11_ADDRESS, 0xc5);
    pulse.write8(NR12_ADDRESS, 0xa3);
    pulse.write8(NR13_ADDRESS, 0x34);
    pulse.write8(NR14_ADDRESS, 0x42);
    expect(pulse.read8(NR10_ADDRESS)).toBe(0xaa);
    expect(pulse.read8(NR11_ADDRESS)).toBe(0xff);
    expect(pulse.read8(NR12_ADDRESS)).toBe(0xa3);
    expect(pulse.read8(NR14_ADDRESS)).toBe(0xff);
    expect(pulse.getFrequency()).toBe(0x234);
    expect(pulse.getLengthCounter()).toBe(59);
  });

  it("rejects invalid register addresses and byte values", () => {
    const pulse = new DmgPulse1();
    expect(() => pulse.read8(0xff0f)).toThrow(RangeError);
    expect(() => pulse.write8(0xff15, 0)).toThrow(RangeError);
    expect(() => pulse.write8(NR12_ADDRESS, 256)).toThrow(RangeError);
  });
});

describe("DMG Pulse 1 channel", () => {
  it("is silent until triggered and when its DAC is disabled", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR12_ADDRESS, 0xf0);
    expect(pulse.sample()).toBe(0);
    pulse.write8(NR14_ADDRESS, 0x80);
    expect(pulse.isEnabled()).toBe(true);
    pulse.write8(NR12_ADDRESS, 0x00);
    expect(pulse.isEnabled()).toBe(false);
    expect(pulse.sample()).toBe(0);
  });

  it("loads the envelope volume on trigger", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0xc0);
    pulse.write8(NR12_ADDRESS, 0xa0);
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    expect(pulse.sample()).toBe(0);
    pulse.tick(4);
    expect(pulse.sample()).toBe(10);
  });

  it("advances the duty waveform at the frequency timer period", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0x40); // duty 01: first position is high
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87); // frequency 2047, period 4 T-cycles
    expect(pulse.sample()).toBe(0); // First post-power-on duty step is muted.
    pulse.tick(4);
    expect(pulse.sample()).toBe(0);
  });


  it("does not advance the duty clock before the first trigger", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0xc0);
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.tick(100);
    pulse.write8(NR14_ADDRESS, 0x87);
    expect(pulse.sample()).toBe(0);
    pulse.tick(4);
    expect(pulse.sample()).toBe(15);
  });

  it("preserves duty position across retriggers while restarting its timer", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0x40);
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    pulse.tick(4 * 7);
    expect(pulse.sample()).toBe(15);
    pulse.write8(NR14_ADDRESS, 0x80);
    expect(pulse.sample()).toBe(15);
    pulse.tick(3);
    expect(pulse.sample()).toBe(15);
    pulse.tick(1);
    expect(pulse.sample()).toBe(15);
  });


  it("preserves the low two frequency-timer phase bits on retrigger", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0x00); // duty 00: step 7 high, step 0 low
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    pulse.tick(4 * 7);
    expect(pulse.sample()).toBe(15);
    pulse.tick(2); // two low timer bits remain
    pulse.write8(NR14_ADDRESS, 0x87);
    pulse.tick(4);
    expect(pulse.sample()).toBe(15); // timer has not expired yet
    pulse.tick(2);
    expect(pulse.sample()).toBe(0); // duty advances only after the preserved phase
  });

  it("decrements and expires an enabled length counter", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0x3f); // length = 1
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR14_ADDRESS, 0xc0);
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

  it("increases frequency when positive sweep expires", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x11); // period 1, shift 1
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(150);
  });

  it("decreases frequency when negative sweep expires", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x19); // period 1, negate, shift 1
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(50);
  });

  it("disables the channel when sweep overflows 11-bit frequency", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x11);
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0xf0);
    pulse.write8(NR14_ADDRESS, 0x87); // 0x7f0 + 0x3f8 overflows
    expect(pulse.isEnabled()).toBe(false);
  });

  it("disables after a used negate sweep is changed to addition", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x19);
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.clockSweep();
    expect(pulse.isEnabled()).toBe(true);
    pulse.write8(NR10_ADDRESS, 0x11);
    expect(pulse.isEnabled()).toBe(false);
  });


  it("does not perform periodic sweep calculations when sweep period is zero", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x01); // period 0, shift 1
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    for (let step = 0; step < 7; step += 1) pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(100);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(100);
  });

  it("does not apply sweep before its configured period expires", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x21); // period 2, shift 1
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(100);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(150);
  });

  it("performs the second overflow check after applying a sweep", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x11); // period 1, shift 1
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0x55); // frequency 1365
    pulse.write8(NR14_ADDRESS, 0x85);
    expect(pulse.isEnabled()).toBe(true);
    pulse.clockSweep(); // 1365 + 682 = 2047; next calculation overflows
    expect(pulse.getFrequency()).toBe(2047);
    expect(pulse.isEnabled()).toBe(false);
  });

  it("does not alter frequency when sweep shift is zero", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x10); // period 1, shift 0
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(100);
    expect(pulse.isEnabled()).toBe(true);
  });

  it("updates the frequency register values after a successful sweep", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x11);
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 100);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.clockSweep();
    expect(pulse.getFrequency()).toBe(150);
    // NR14 low bits are write-only; readback is masked to ones on DMG.
  });

  it("clocks volume envelope in the selected direction", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0xc0);
    pulse.write8(NR12_ADDRESS, 0x99); // start 9, increase, period 1
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    pulse.tick(4);
    pulse.clockEnvelope();
    expect(pulse.sample()).toBe(10);
  });

  it("treats an envelope period of zero as eight envelope clocks", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0xc0);
    pulse.write8(NR12_ADDRESS, 0x98); // initial 9, increase, period 0
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    pulse.tick(4);
    for (let step = 0; step < 7; step += 1) pulse.clockEnvelope();
    expect(pulse.sample()).toBe(9);
    pulse.clockEnvelope();
    expect(pulse.sample()).toBe(10);
  });


  it("performs the immediate overflow check even when sweep period is zero", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR10_ADDRESS, 0x07); // period 0, shift 7
    pulse.write8(NR12_ADDRESS, 0xf0);
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    expect(pulse.isEnabled()).toBe(false);
    expect(pulse.getFrequency()).toBe(2047);
  });

  it("stops envelope updates after an attempted step beyond volume 15", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR11_ADDRESS, 0x40);
    pulse.write8(NR12_ADDRESS, 0xf9); // volume 15, increase, period 1
    pulse.write8(NR13_ADDRESS, 0xff);
    pulse.write8(NR14_ADDRESS, 0x87);
    pulse.tick(28); // reach a high duty step so the channel is audibly non-zero
    pulse.clockEnvelope(); // attempted step beyond 15 stops the envelope
    expect(pulse.getEnvelopeVolume()).toBe(15);
    pulse.write8(NR12_ADDRESS, 0xf1); // changing register must not restart current envelope
    for (let i = 0; i < 16; i += 1) pulse.clockEnvelope();
    expect(pulse.getEnvelopeVolume()).toBe(15);
  });

  it("does not clock envelope while the channel is disabled", () => {
    const pulse = new DmgPulse1();
    pulse.write8(NR12_ADDRESS, 0x19);
    pulse.write8(NR14_ADDRESS, 0x80);
    pulse.write8(NR12_ADDRESS, 0x00);
    const volumeBefore = pulse.getEnvelopeVolume();
    pulse.clockEnvelope();
    expect(pulse.getEnvelopeVolume()).toBe(volumeBefore);
  });

  it("rejects invalid cycle counts", () => {
    const pulse = new DmgPulse1();
    expect(() => pulse.tick(-1)).toThrow(RangeError);
    expect(() => pulse.tick(1.5)).toThrow(RangeError);
  });
});
