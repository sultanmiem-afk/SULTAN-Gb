import { describe, expect, it } from "vitest";
import { DmgSerialCable } from "../src/memory/serial-cable";
import { DmgSerialPort } from "../src/memory/serial";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";

describe("DMG serial link cable", () => {
  it("exchanges a byte between internal-clock master and external-clock peer", () => {
    const flagsA = new DmgInterruptFlags();
    const flagsB = new DmgInterruptFlags();
    const cable = new DmgSerialCable();
    const portA = new DmgSerialPort(flagsA, cable.endpointA);
    const portB = new DmgSerialPort(flagsB, cable.endpointB);
    cable.attach(portA, portB);
    portA.write8(0xff01, 0xa5);
    portB.write8(0xff01, 0x3c);
    portA.write8(0xff02, 0x81);
    portB.write8(0xff02, 0x80);

    portA.tick(4096);
    expect(portA.read8(0xff01)).toBe(0x3c);
    expect(portB.read8(0xff01)).toBe(0xa5);
    expect(flagsA.isRequested(InterruptSource.Serial)).toBe(true);
    expect(flagsB.isRequested(InterruptSource.Serial)).toBe(true);
  });

  it("requires two distinct ports", () => {
    const flags = new DmgInterruptFlags();
    const port = new DmgSerialPort(flags);
    expect(() => new DmgSerialCable().attach(port, port)).toThrow(RangeError);
  });
});
