import { describe, expect, it, vi } from "vitest";
import {
  DIV_ADDRESS,
  DmgTimer,
  TAC_ADDRESS,
  TIMA_ADDRESS,
  TMA_ADDRESS,
} from "../src/memory/timer";
import { InterruptSource } from "../src/memory/interrupt-flags";

function makeTimer() {
  const interrupts = { request: vi.fn() };
  return { timer: new DmgTimer(interrupts), interrupts };
}

describe("DMG timer registers", () => {
  it("exposes DIV as the upper byte of the divider counter", () => {
    const { timer } = makeTimer();
    timer.tick(0x1234);
    expect(timer.read8(DIV_ADDRESS)).toBe(0x12);
  });

  it("resets the divider counter when DIV is written", () => {
    const { timer } = makeTimer();
    timer.tick(0x1200);
    timer.write8(DIV_ADDRESS, 0xff);
    expect(timer.read8(DIV_ADDRESS)).toBe(0);
  });

  it("reads unused TAC bits as one and stores only the low three bits", () => {
    const { timer } = makeTimer();
    expect(timer.read8(TAC_ADDRESS)).toBe(0xf8);
    timer.write8(TAC_ADDRESS, 0xff);
    expect(timer.read8(TAC_ADDRESS)).toBe(0xff);
  });

  it("stores TIMA and TMA independently", () => {
    const { timer } = makeTimer();
    timer.write8(TIMA_ADDRESS, 0x35);
    timer.write8(TMA_ADDRESS, 0x91);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0x35);
    expect(timer.read8(TMA_ADDRESS)).toBe(0x91);
  });

  it.each([-1, 1.5, Number.NaN])("rejects invalid T-cycle count %s", (cycles) => {
    const { timer } = makeTimer();
    expect(() => timer.tick(cycles)).toThrow(RangeError);
  });

  it.each([0x100, -1, 2.5])("rejects invalid register byte %s", (value) => {
    const { timer } = makeTimer();
    expect(() => timer.write8(TIMA_ADDRESS, value)).toThrow(RangeError);
  });

  it("rejects addresses outside the timer registers", () => {
    const { timer } = makeTimer();
    expect(() => timer.read8(0xff03)).toThrow(RangeError);
    expect(() => timer.write8(0xff08, 0)).toThrow(RangeError);
  });
});

describe("DMG timer clock", () => {
  it.each([
    [0x00, 1024],
    [0x01, 16],
    [0x02, 64],
    [0x03, 256],
  ])("increments at TAC frequency selection %s", (selection, period) => {
    const { timer } = makeTimer();
    timer.write8(TAC_ADDRESS, 0x04 | selection);
    timer.tick(period - 1);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0);
    timer.tick(1);
    expect(timer.read8(TIMA_ADDRESS)).toBe(1);
  });

  it("does not increment while the timer is disabled", () => {
    const { timer } = makeTimer();
    timer.tick(4096);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0);
  });


  it("clocks DIV-APU on the falling edge of divider bit 12", () => {
    const apuClock = vi.fn();
    const interrupts = { request: vi.fn() };
    const timer = new DmgTimer(interrupts, apuClock);

    timer.tick(8191);
    expect(apuClock).not.toHaveBeenCalled();
    timer.tick(1);
    expect(apuClock).toHaveBeenCalledTimes(1);

    timer.tick(8191);
    expect(apuClock).toHaveBeenCalledTimes(1);
    timer.tick(1);
    expect(apuClock).toHaveBeenCalledTimes(2);
  });

  it("clocks DIV-APU when DIV reset creates a falling edge", () => {
    const apuClock = vi.fn();
    const timer = new DmgTimer({ request: vi.fn() }, apuClock);
    timer.tick(4096);
    expect(apuClock).not.toHaveBeenCalled();

    timer.write8(DIV_ADDRESS, 0);
    expect(apuClock).toHaveBeenCalledTimes(1);
  });

  it("does not clock DIV-APU when DIV reset occurs while its signal is low", () => {
    const apuClock = vi.fn();
    const timer = new DmgTimer({ request: vi.fn() }, apuClock);
    timer.tick(2048);
    timer.write8(DIV_ADDRESS, 0);
    expect(apuClock).not.toHaveBeenCalled();
  });

  it("increments TIMA on a falling edge caused by DIV reset", () => {
    const { timer } = makeTimer();
    timer.write8(TAC_ADDRESS, 0x05); // enabled, divider bit 3
    timer.tick(8); // selected divider bit is high
    timer.write8(DIV_ADDRESS, 0);
    expect(timer.read8(TIMA_ADDRESS)).toBe(1);
  });

  it("increments TIMA on a falling edge caused by TAC change", () => {
    const { timer } = makeTimer();
    timer.write8(TAC_ADDRESS, 0x04); // enabled, divider bit 9
    timer.tick(512); // bit 9 is high while bit 3 is low
    timer.write8(TAC_ADDRESS, 0x05); // switch to bit 3: high-to-low transition
    expect(timer.read8(TIMA_ADDRESS)).toBe(1);
  });
});

describe("DMG timer overflow and interrupt", () => {
  it("reloads TMA and requests the timer interrupt after four T-cycles", () => {
    const { timer, interrupts } = makeTimer();
    timer.write8(TMA_ADDRESS, 0x42);
    timer.write8(TIMA_ADDRESS, 0xff);
    timer.write8(TAC_ADDRESS, 0x05);
    timer.tick(16); // first falling edge overflows TIMA
    expect(timer.read8(TIMA_ADDRESS)).toBe(0);
    expect(interrupts.request).not.toHaveBeenCalled();

    timer.tick(3);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0);
    expect(interrupts.request).not.toHaveBeenCalled();

    timer.tick(1);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0x42);
    expect(interrupts.request).toHaveBeenCalledTimes(1);
    expect(interrupts.request).toHaveBeenCalledWith(InterruptSource.Timer);
  });

  it("cancels a pending reload when TIMA is written during the delay", () => {
    const { timer, interrupts } = makeTimer();
    timer.write8(TMA_ADDRESS, 0x77);
    timer.write8(TIMA_ADDRESS, 0xff);
    timer.write8(TAC_ADDRESS, 0x05);
    timer.tick(16);
    timer.write8(TIMA_ADDRESS, 0x19);
    timer.tick(4);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0x19);
    expect(interrupts.request).not.toHaveBeenCalled();
  });

  it("allows a zero-cycle tick without changing state", () => {
    const { timer } = makeTimer();
    timer.write8(TAC_ADDRESS, 0x05);
    timer.tick(0);
    expect(timer.read8(TIMA_ADDRESS)).toBe(0);
  });
});
