import { describe, expect, it, vi } from "vitest";
import { DmgApu } from "../src/audio/apu";
import { DmgTimer } from "../src/memory/timer";
import { InterruptSource } from "../src/memory/interrupt-flags";

const fallback = () => ({ read8: vi.fn(() => 0xff), write8: vi.fn() });
const timer = () => new DmgTimer({ request: vi.fn((_: InterruptSource) => {}) });

describe("DMG APU composition", () => {
  it("routes all channel register ranges", () => {
    const fb = fallback(); const apu = new DmgApu(fb);
    apu.write8(0xff12, 0xf0); apu.write8(0xff17, 0xa0);
    apu.write8(0xff1a, 0x80); apu.write8(0xff21, 0xf0);
    expect(apu.read8(0xff12)).toBe(0xf0);
    expect(apu.read8(0xff17)).toBe(0xa0);
    expect(apu.read8(0xff1a)).toBe(0xff);
    expect(apu.read8(0xff21)).toBe(0xf0);
    expect(fb.read8).not.toHaveBeenCalled();
  });

  it("routes wave RAM through channel 3", () => {
    const apu = new DmgApu(fallback());
    apu.write8(0xff30, 0xab);
    expect(apu.read8(0xff30)).toBe(0xab);
    expect(apu.read8(0xff31)).toBe(0);
  });

  it("delegates holes and global registers to the fallback", () => {
    const fb = fallback(); const apu = new DmgApu(fb);
    expect(apu.read8(0xff15)).toBe(0xff);
    expect(apu.read8(0xff24)).toBe(0xff);
    apu.write8(0xff26, 0x80);
    expect(fb.read8).toHaveBeenCalledWith(0xff15);
    expect(fb.read8).toHaveBeenCalledWith(0xff24);
    expect(fb.write8).toHaveBeenCalledWith(0xff26, 0x80);
  });

  it("connects DIV-APU falling edges and supports disconnecting", () => {
    const apu = new DmgApu(fallback()); const div = timer();
    const disconnect = apu.connectTimer(div);
    div.tick(8191); expect(apu.frameSequencer.getStep()).toBe(0);
    div.tick(1); expect(apu.frameSequencer.getStep()).toBe(1);
    div.tick(8192); expect(apu.frameSequencer.getStep()).toBe(2);
    disconnect(); div.tick(8192);
    expect(apu.frameSequencer.getStep()).toBe(2);
  });

  it("ticks both pulse generators together", () => {
    const apu = new DmgApu(fallback());
    apu.write8(0xff11, 0xc0); apu.write8(0xff12, 0xf0); apu.write8(0xff13, 0xff); apu.write8(0xff14, 0x87);
    apu.write8(0xff16, 0xc0); apu.write8(0xff17, 0xf0); apu.write8(0xff18, 0xff); apu.write8(0xff19, 0x87);
    apu.tick(4);
    expect(apu.pulse1.sample()).toBeGreaterThan(0);
    expect(apu.pulse2.sample()).toBeGreaterThan(0);
  });

  it("rejects invalid addresses and bytes", () => {
    const apu = new DmgApu(fallback());
    expect(() => apu.read8(0xff0f)).toThrow(RangeError);
    expect(() => apu.write8(0xff40, 0)).toThrow(RangeError);
    expect(() => apu.write8(0xff24, 256)).toThrow(RangeError);
  });
});
