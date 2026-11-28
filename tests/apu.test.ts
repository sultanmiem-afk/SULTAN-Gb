import { describe, expect, it, vi } from "vitest";
import { DmgApu, NR50_ADDRESS, NR51_ADDRESS, NR52_ADDRESS } from "../src/audio/apu";
import { DmgTimer } from "../src/memory/timer";
import { DmgIoRegisters } from "../src/memory/io-registers";
import { InterruptSource } from "../src/memory/interrupt-flags";

const fallback = () => ({ read8: vi.fn(() => 0xff), write8: vi.fn() });
const timer = () => new DmgTimer({ request: vi.fn((_: InterruptSource) => {}) });

describe("DMG APU", () => {
  it("starts powered off and reads NR52 reserved bits as ones", () => {
    const apu = new DmgApu(fallback());
    expect(apu.read8(NR52_ADDRESS)).toBe(0x70);
    expect(apu.isPowered()).toBe(false);
  });

  it("implements NR50/NR51 and ignores writes to NR52 status bits", () => {
    const apu = new DmgApu(fallback());
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(NR50_ADDRESS, 0x77);
    apu.write8(NR51_ADDRESS, 0xa5);
    apu.write8(NR52_ADDRESS, 0x8f);
    expect(apu.read8(NR50_ADDRESS)).toBe(0x77);
    expect(apu.read8(NR51_ADDRESS)).toBe(0xa5);
    expect(apu.read8(NR52_ADDRESS)).toBe(0xf0);
  });

  it("sets NR52 channel status when a DAC-enabled channel is triggered", () => {
    const apu = new DmgApu(fallback());
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(0xff11, 0xc0);
    apu.write8(0xff12, 0xf0);
    apu.write8(0xff14, 0x80);
    expect(apu.read8(NR52_ADDRESS) & 1).toBe(1);
  });

  it("powers off channel state while retaining wave RAM and DMG length counters", () => {
    const apu = new DmgApu(fallback());
    apu.write8(0xff30, 0xab);
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(0xff11, 0xc1);
    apu.write8(0xff12, 0xf0);
    apu.write8(NR52_ADDRESS, 0);
    expect(apu.read8(0xff12)).toBe(0);
    expect(apu.read8(0xff30)).toBe(0xab);
    apu.write8(0xff11, 0x3e);
    expect(apu.pulse1.getLengthCounter()).toBe(2);
    apu.write8(0xff12, 0xf0);
    expect(apu.read8(0xff12)).toBe(0);
  });

  it("routes sound channel registers and wave RAM while powered on", () => {
    const apu = new DmgApu(fallback());
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(0xff12, 0xf0);
    apu.write8(0xff30, 0xab);
    expect(apu.read8(0xff12)).toBe(0xf0);
    expect(apu.read8(0xff30)).toBe(0xab);
  });

  it("clocks the frame sequencer on DIV-APU edges only while powered", () => {
    const apu = new DmgApu(fallback());
    const div = timer();
    const disconnect = apu.connectTimer(div);
    div.tick(8192);
    expect(apu.frameSequencer.getStep()).toBe(0);
    apu.write8(NR52_ADDRESS, 0x80);
    div.tick(8192);
    expect(apu.frameSequencer.getStep()).toBe(1);
    disconnect();
  });

  it("clocks the APU sequencer when DIV reset creates a falling edge", () => {
    const apu = new DmgApu(fallback());
    const div = timer();
    apu.connectTimer(div);
    apu.write8(NR52_ADDRESS, 0x80);
    div.tick(4096); // DIV bit 12 is now high, before its natural falling edge.
    expect(apu.frameSequencer.getStep()).toBe(0);
    div.write8(0xff04, 0);
    expect(apu.frameSequencer.getStep()).toBe(1);
  });

  it("generates interleaved stereo samples at the configured sample rate", () => {
    const apu = new DmgApu(fallback(), { sampleRate: 44_100 });
    apu.write8(NR52_ADDRESS, 0x80);
    apu.tick(4194);
    const samples = apu.drainSamples();
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.length % 2).toBe(0);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(apu.drainSamples().length).toBe(0);
  });

  it("keeps fractional sample timing exact across differently sized ticks", () => {
    const whole = new DmgApu(fallback(), { sampleRate: 44_100 });
    const split = new DmgApu(fallback(), { sampleRate: 44_100 });
    whole.write8(NR52_ADDRESS, 0x80);
    split.write8(NR52_ADDRESS, 0x80);
    whole.tick(4194);
    split.tick(1000);
    split.tick(777);
    split.tick(2417);
    const wholeSamples = whole.drainSamples();
    const splitSamples = split.drainSamples();
    expect(wholeSamples.length).toBe(88);
    expect(Array.from(splitSamples)).toEqual(Array.from(wholeSamples));
  });


  it("keeps channel and sample state identical for batched and single-cycle APU ticks", () => {
    const batched = new DmgApu(fallback(), { sampleRate: 44_100 });
    const stepped = new DmgApu(fallback(), { sampleRate: 44_100 });
    const configure = (apu: DmgApu) => {
      apu.write8(NR52_ADDRESS, 0x80);
      apu.write8(NR50_ADDRESS, 0x77);
      apu.write8(NR51_ADDRESS, 0xff);
      apu.write8(0xff11, 0x80); apu.write8(0xff12, 0xf3);
      apu.write8(0xff13, 0x80); apu.write8(0xff14, 0x87);
      apu.write8(0xff16, 0x40); apu.write8(0xff17, 0xa2);
      apu.write8(0xff18, 0x40); apu.write8(0xff19, 0x85);
      apu.write8(0xff30, 0x12); apu.write8(0xff31, 0x34);
      apu.write8(0xff1a, 0x80); apu.write8(0xff1c, 0x20);
      apu.write8(0xff1d, 0x20); apu.write8(0xff1e, 0x86);
      apu.write8(0xff20, 0x20); apu.write8(0xff21, 0xf2);
      apu.write8(0xff22, 0x15); apu.write8(0xff23, 0x80);
    };
    configure(batched);
    configure(stepped);
    batched.tick(8192);
    for (let cycle = 0; cycle < 8192; cycle += 1) stepped.tick(1);
    expect(batched.read8(NR52_ADDRESS)).toBe(stepped.read8(NR52_ADDRESS));
    expect(Array.from(batched.drainSamples())).toEqual(Array.from(stepped.drainSamples()));
  });

  it("clears the wave sample buffer on APU power-on", () => {
    const apu = new DmgApu(fallback(), { sampleRate: 4_194_304 });
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(0xff30, 0xab);
    apu.write8(0xff1a, 0x80);
    apu.write8(0xff1c, 0x20);
    apu.write8(0xff1d, 0xff);
    apu.write8(0xff1e, 0x87);
    apu.tick(2);
    expect(apu.wave.sample()).toBe(11);
    apu.write8(NR52_ADDRESS, 0);
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(0xff1a, 0x80);
    apu.write8(0xff1c, 0x20);
    apu.write8(0xff1d, 0xff);
    apu.write8(0xff1e, 0x87);
    expect(apu.wave.sample()).toBe(0);
  });

  it("emits silence while powered off", () => {
    const apu = new DmgApu(fallback(), { sampleRate: 4_194_304 });
    apu.tick(2);
    expect(Array.from(apu.drainSamples())).toEqual([0, 0, 0, 0]);
  });

  it("routes output independently to left and right using NR51", () => {
    const apu = new DmgApu(fallback(), { sampleRate: 4_194_304 });
    apu.write8(NR52_ADDRESS, 0x80);
    apu.write8(0xff11, 0xc0);
    apu.write8(0xff12, 0xf0);
    apu.write8(0xff14, 0x80);
    apu.write8(NR50_ADDRESS, 0x77);
    apu.write8(NR51_ADDRESS, 0x10);
    apu.tick(1);
    const sample = apu.drainSamples();
    expect(sample[0]).not.toBe(0);
    expect(sample[1]).toBe(0);
  });

  it("automatically maps FF10-FF3F through DmgIoRegisters when APU is supplied", () => {
    const apu = new DmgApu(fallback());
    const ioFallback = fallback();
    const io = new DmgIoRegisters([], ioFallback, apu);
    io.write8(NR52_ADDRESS, 0x80);
    io.write8(NR50_ADDRESS, 0x55);
    expect(io.read8(NR50_ADDRESS)).toBe(0x55);
    expect(io.read8(NR52_ADDRESS) & 0x80).toBe(0x80);
    expect(ioFallback.read8).not.toHaveBeenCalled();
  });

  it("delegates unimplemented APU register holes to its fallback while powered", () => {
    const fb = fallback();
    const apu = new DmgApu(fb);
    apu.write8(NR52_ADDRESS, 0x80);
    expect(apu.read8(0xff15)).toBe(0xff);
    expect(fb.read8).toHaveBeenCalledWith(0xff15);
  });

  it("rejects invalid addresses, bytes, sample rates and cycle counts", () => {
    expect(() => new DmgApu(fallback(), { sampleRate: 0 })).toThrow(RangeError);
    const apu = new DmgApu(fallback());
    expect(() => apu.read8(0xff0f)).toThrow(RangeError);
    expect(() => apu.write8(0xff40, 0)).toThrow(RangeError);
    expect(() => apu.write8(NR50_ADDRESS, 256)).toThrow(RangeError);
    expect(() => apu.tick(-1)).toThrow(RangeError);
  });
});
