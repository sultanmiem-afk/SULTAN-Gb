import { describe, expect, it } from "vitest";
import {
  PULSE_DUTY_PATTERNS,
  assertPulseByte,
  assertPulseCycles,
  pulseDacEnabled,
  pulseEnvelopePeriod,
  pulsePeriodInTCycles,
  pulseSampleLevel,
} from "../src/audio/pulse-channel-common";

describe("shared DMG pulse channel primitives", () => {
  it("calculates the frequency timer period at both frequency limits", () => {
    expect(pulsePeriodInTCycles(0)).toBe(8192);
    expect(pulsePeriodInTCycles(2047)).toBe(4);
  });

  it("decodes envelope periods and treats zero as the caller-managed eight-step period", () => {
    expect(pulseEnvelopePeriod(0xf8)).toBe(0);
    expect(pulseEnvelopePeriod(0xf5)).toBe(5);
  });

  it("uses the DMG envelope upper bits to determine DAC power", () => {
    expect(pulseDacEnabled(0x00)).toBe(false);
    expect(pulseDacEnabled(0x07)).toBe(false);
    expect(pulseDacEnabled(0x08)).toBe(true);
    expect(pulseDacEnabled(0xf0)).toBe(true);
  });

  it("shares the four hardware duty patterns", () => {
    expect(PULSE_DUTY_PATTERNS).toEqual([
      [0, 0, 0, 0, 0, 0, 0, 1],
      [1, 0, 0, 0, 0, 0, 0, 1],
      [1, 0, 0, 0, 0, 1, 1, 1],
      [0, 1, 1, 1, 1, 1, 1, 0],
    ]);
  });

  it("returns silence when disabled, DAC-off, or first-step-muted", () => {
    expect(pulseSampleLevel(false, true, false, 0x40, 0, 12)).toBe(0);
    expect(pulseSampleLevel(true, false, false, 0x40, 0, 12)).toBe(0);
    expect(pulseSampleLevel(true, true, true, 0x40, 0, 12)).toBe(0);
  });

  it("samples the selected duty bit at the current position", () => {
    expect(pulseSampleLevel(true, true, false, 0x40, 0, 11)).toBe(11);
    expect(pulseSampleLevel(true, true, false, 0x40, 1, 11)).toBe(0);
    expect(pulseSampleLevel(true, true, false, 0xc0, 1, 7)).toBe(7);
  });

  it("validates bytes and T-cycle counts consistently for both channels", () => {
    expect(() => assertPulseByte(0, 1)).not.toThrow();
    expect(() => assertPulseByte(255, 2)).not.toThrow();
    expect(() => assertPulseByte(256, 1)).toThrow(RangeError);
    expect(() => assertPulseByte(-1, 2)).toThrow(RangeError);
    expect(() => assertPulseCycles(0)).not.toThrow();
    expect(() => assertPulseCycles(4)).not.toThrow();
    expect(() => assertPulseCycles(1.5)).toThrow(RangeError);
    expect(() => assertPulseCycles(-1)).toThrow(RangeError);
  });
});
