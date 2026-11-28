import { describe, expect, it, vi } from "vitest";
import { DmgSerialPort } from "../src/memory/serial";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";

describe("DMG serial port", () => {
  it("shifts eight bits at 512 T-cycles per bit and requests an interrupt", () => {
    const flags = new DmgInterruptFlags();
    const link = { exchangeBit: vi.fn(() => 1) };
    const serial = new DmgSerialPort(flags, link);
    serial.write8(0xff01, 0xa5);
    serial.write8(0xff02, 0x81);
    serial.tick(4095);
    expect(serial.isTransferring).toBe(true);
    expect(serial.bitsTransferred).toBe(7);
    expect(flags.isRequested(InterruptSource.Serial)).toBe(false);
    serial.tick(1);
    expect(serial.isTransferring).toBe(false);
    expect(serial.read8(0xff01)).toBe(0xff);
    expect(serial.read8(0xff02) & 0x80).toBe(0);
    expect(link.exchangeBit).toHaveBeenCalledTimes(8);
    expect(flags.isRequested(InterruptSource.Serial)).toBe(true);
  });

  it("supports externally clocked transfers one bit at a time", () => {
    const flags = new DmgInterruptFlags();
    const serial = new DmgSerialPort(flags);
    serial.write8(0xff01, 0x35);
    serial.write8(0xff02, 0x80);
    serial.tick(4096);
    expect(serial.bitsTransferred).toBe(0);
    for (const bit of [1,0,1,0,1,0,1,0]) serial.clockExternalBit(bit);
    expect(serial.read8(0xff01)).toBe(0xaa);
    expect(serial.isTransferring).toBe(false);
    expect(flags.isRequested(InterruptSource.Serial)).toBe(true);
  });

  it("preserves partial bit timing and can abort transfer", () => {
    const serial = new DmgSerialPort(new DmgInterruptFlags());
    serial.write8(0xff01, 0);
    serial.write8(0xff02, 0x81);
    serial.tick(511);
    expect(serial.bitsTransferred).toBe(0);
    serial.tick(1);
    expect(serial.bitsTransferred).toBe(1);
    serial.write8(0xff02, 0x00);
    expect(serial.isTransferring).toBe(false);
  });

  it("validates addresses, bytes and external link bits", () => {
    const serial = new DmgSerialPort(new DmgInterruptFlags(), { exchangeBit: () => 2 });
    serial.write8(0xff02, 0x81);
    expect(() => serial.tick(512)).toThrow(RangeError);
    expect(() => serial.read8(0xff03)).toThrow(RangeError);
    expect(() => serial.write8(0xff01, 256)).toThrow(RangeError);
  });
});
