import { describe, expect, it, vi } from "vitest";
import {
  getAddressRange,
  getEchoSourceAddress,
  getMemoryRegion,
} from "../src/memory/address-map";
import { DmgHighRam } from "../src/memory/high-ram";
import { DmgInterruptEnable } from "../src/memory/interrupt-enable";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";
import { DmgIoRegisters } from "../src/memory/io-registers";
import { DmgMemoryBus, type MemoryBusDevices } from "../src/memory/memory-bus";
import type { MemoryMappedDevice } from "../src/memory/memory-device";
import { DmgOam } from "../src/memory/oam";
import { DmgVideoRam } from "../src/memory/video-ram";
import { DmgWorkRam } from "../src/memory/work-ram";
import { DmgTimer, DIV_ADDRESS, TIMA_ADDRESS, TMA_ADDRESS, TAC_ADDRESS } from "../src/memory/timer";
import { DmgPpuRegisters } from "../src/ppu/registers";

function createDevice(initial = 0): MemoryMappedDevice & { read: ReturnType<typeof vi.fn>; write: ReturnType<typeof vi.fn> } {
  let value = initial;
  return {
    read: vi.fn(() => value),
    write: vi.fn((_address: number, next: number) => { value = next; }),
    read8: vi.fn(() => value),
    write8: vi.fn((_address: number, next: number) => { value = next; }),
  };
}

describe("DMG address map", () => {
  it.each([
    [0x0000, "cartridge-rom"],
    [0x7fff, "cartridge-rom"],
    [0x8000, "video-ram"],
    [0x9fff, "video-ram"],
    [0xc000, "work-ram"],
    [0xe000, "echo-ram"],
    [0xfdff, "echo-ram"],
    [0xfe00, "sprite-attribute-memory"],
    [0xfea0, "unusable"],
    [0xff00, "io-registers"],
    [0xff0f, "interrupt-flags"],
    [0xff10, "io-registers"],
    [0xff80, "high-ram"],
    [0xffff, "interrupt-enable"],
  ] as const)("classifies %s", (address, region) => {
    expect(getMemoryRegion(address)).toBe(region);
    expect(getAddressRange(address).region).toBe(region);
  });

  it.each([ -1, 0x10000, 1.5, Number.NaN, Number.POSITIVE_INFINITY ])(
    "rejects invalid address %s",
    (address) => expect(() => getMemoryRegion(address)).toThrow(RangeError),
  );

  it.each([[0xe000, 0xc000], [0xf000, 0xd000], [0xfdff, 0xddff]] as const)(
    "translates echo address %s to %s",
    (echo, source) => expect(getEchoSourceAddress(echo)).toBe(source),
  );
  it("returns null outside echo RAM", () => {
    expect(getEchoSourceAddress(0xdfff)).toBeNull();
    expect(getEchoSourceAddress(0xfe00)).toBeNull();
  });
});

describe.each([
  ["WRAM", () => new DmgWorkRam(), 0xc000, 0xdfff],
  ["VRAM", () => new DmgVideoRam(), 0x8000, 0x9fff],
  ["OAM", () => new DmgOam(), 0xfe00, 0xfe9f],
  ["HRAM", () => new DmgHighRam(), 0xff80, 0xfffe],
] as const)("%s", (_name, create, start, end) => {
  it("stores bytes at both ends of its address range", () => {
    const memory = create();
    memory.write8(start, 0x5a);
    memory.write8(end, 0xa5);
    expect(memory.read8(start)).toBe(0x5a);
    expect(memory.read8(end)).toBe(0xa5);
  });

  it("rejects addresses outside its range", () => {
    const memory = create();
    expect(() => memory.read8(start - 1)).toThrow(RangeError);
    expect(() => memory.write8(end + 1, 0)).toThrow(RangeError);
  });

  it.each([-1, 0x100, 1.5, Number.NaN])(
    "rejects invalid byte %s",
    (value) => expect(() => create().write8(start, value)).toThrow(RangeError),
  );
});

describe("interrupt registers", () => {
  it("stores IF requests and reads unused bits as one", () => {
    const flags = new DmgInterruptFlags();
    expect(flags.read8(0xff0f)).toBe(0xe0);
    flags.request(InterruptSource.VBlank);
    flags.request(InterruptSource.Timer);
    expect(flags.read8(0xff0f)).toBe(0xe5);
    flags.clear(InterruptSource.VBlank);
    expect(flags.read8(0xff0f)).toBe(0xe4);
    expect(flags.isRequested(InterruptSource.Timer)).toBe(true);
  });

  it("masks IF writes to the five implemented bits", () => {
    const flags = new DmgInterruptFlags();
    flags.write8(0xff0f, 0xff);
    expect(flags.read8(0xff0f)).toBe(0xff);
  });

  it("stores IE enables and reads unused bits as one", () => {
    const enable = new DmgInterruptEnable();
    expect(enable.read8(0xffff)).toBe(0xe0);
    enable.enable(InterruptSource.Joypad);
    expect(enable.read8(0xffff)).toBe(0xf0);
    enable.disable(InterruptSource.Joypad);
    expect(enable.read8(0xffff)).toBe(0xe0);
  });

  it("rejects invalid source values", () => {
    const flags = new DmgInterruptFlags();
    expect(() => flags.request(5 as InterruptSource)).toThrow(RangeError);
    expect(() => flags.clear(-1 as InterruptSource)).toThrow(RangeError);
  });
});

describe("I/O register router", () => {
  it("routes mapped addresses and delegates unmapped addresses", () => {
    const mapped = createDevice(0x12);
    const fallback = createDevice(0x34);
    const io = new DmgIoRegisters(
      [{ start: 0xff00, end: 0xff00, device: mapped }],
      fallback,
    );
    expect(io.read8(0xff00)).toBe(0x12);
    expect(mapped.read8).toHaveBeenCalledWith(0xff00);
    expect(io.read8(0xff01)).toBe(0x34);
    expect(fallback.read8).toHaveBeenCalledWith(0xff01);
    io.write8(0xff00, 0x56);
    expect(mapped.write8).toHaveBeenCalledWith(0xff00, 0x56);
  });

  it("rejects overlapping, out-of-range, and IF mappings", () => {
    const device = createDevice();
    expect(() => new DmgIoRegisters([
      { start: 0xff00, end: 0xff02, device },
      { start: 0xff02, end: 0xff03, device },
    ], device)).toThrow(RangeError);
    expect(() => new DmgIoRegisters([
      { start: 0xfeff, end: 0xff00, device },
    ], device)).toThrow(RangeError);
    expect(() => new DmgIoRegisters([
      { start: 0xff0f, end: 0xff0f, device },
    ], device)).toThrow(RangeError);
  });

  it("rejects direct IF access and invalid byte writes", () => {
    const device = createDevice();
    const io = new DmgIoRegisters([], device);
    expect(() => io.read8(0xff0f)).toThrow(RangeError);
    expect(() => io.write8(0xff00, 256)).toThrow(RangeError);
  });
});

describe("DMG memory bus integration", () => {
  function makeBus() {
    const cartridge = createDevice();
    const videoRam = new DmgVideoRam();
    const ppuRegisters = new DmgPpuRegisters();
    const workRam = new DmgWorkRam();
    const oam = new DmgOam();
    const unusable = createDevice(0xff);
    const fallback = createDevice();
    const flags = new DmgInterruptFlags();
    const highRam = new DmgHighRam();
    const enable = new DmgInterruptEnable();
    const timer = new DmgTimer(flags);
    const io = new DmgIoRegisters([
      { start: DIV_ADDRESS, end: TAC_ADDRESS, device: timer },
    ], fallback);
    const devices: MemoryBusDevices = {
      cartridge, videoRam, workRam, oam, unusable, io,
      interruptFlags: flags, highRam, interruptEnable: enable,
    };
    return { bus: new DmgMemoryBus(devices, ppuRegisters), workRam, videoRam, oam, ppuRegisters, fallback, flags, enable, timer };
  }

  it("routes RAM devices and aliases echo RAM to WRAM", () => {
    const { bus } = makeBus();
    bus.write8(0xc123, 0x77);
    expect(bus.read8(0xe123)).toBe(0x77);
    bus.write8(0x8123, 0x88);
    expect(bus.read8(0x8123)).toBe(0x88);
    bus.write8(0xfe00, 0x99);
    expect(bus.read8(0xfe00)).toBe(0x99);
    bus.write8(0xff80, 0xaa);
    expect(bus.read8(0xff80)).toBe(0xaa);
  });

  it("enforces PPU VRAM/OAM restrictions through CPU bus mappings", () => {
    const { bus, videoRam, oam, ppuRegisters } = makeBus();
    videoRam.write8(0x8000, 0x45);
    oam.write8(0xfe00, 0x67);
    ppuRegisters.write8(0xff40, 0x80);

    ppuRegisters.setMode(3);
    expect(bus.read8(0x8000)).toBe(0xff);
    expect(bus.read8(0xfe00)).toBe(0xff);
    expect(bus.read8ForDma(0x8000)).toBe(0x45);
    expect(bus.read8ForDma(0xfe00)).toBe(0x67);
    bus.write8(0x8000, 0x99);
    bus.write8(0xfe00, 0xaa);
    expect(videoRam.read8(0x8000)).toBe(0x45);
    expect(oam.read8(0xfe00)).toBe(0x67);

    ppuRegisters.setMode(2);
    expect(bus.read8(0x8000)).toBe(0x45);
    expect(bus.read8(0xfe00)).toBe(0xff);
    ppuRegisters.setMode(0);
    expect(bus.read8(0xfe00)).toBe(0x67);
  });

  it("routes IF and IE to their dedicated devices", () => {
    const { bus } = makeBus();
    bus.write8(0xff0f, 0xe4);
    bus.write8(0xffff, 0xf0);
    expect(bus.read8(0xff0f)).toBe(0xe4);
    expect(bus.read8(0xffff)).toBe(0xf0);
  });

  it("delegates general I/O and unusable addresses", () => {
    const { bus, fallback } = makeBus();
    bus.write8(0xff00, 0x42);
    expect(bus.read8(0xff00)).toBe(0x42);
    expect(fallback.read8).toHaveBeenCalledWith(0xff00);
    expect(bus.read8(0xfea0)).toBe(0xff);
  });

  it("routes DIV, TIMA, TMA, and TAC through the I/O router", () => {
    const { bus, timer } = makeBus();
    bus.write8(TMA_ADDRESS, 0x6a);
    bus.write8(TIMA_ADDRESS, 0x25);
    bus.write8(TAC_ADDRESS, 0x05);
    expect(bus.read8(TMA_ADDRESS)).toBe(0x6a);
    expect(bus.read8(TIMA_ADDRESS)).toBe(0x25);
    timer.tick(8);
    expect(bus.read8(DIV_ADDRESS)).toBe(0);
    expect(bus.read8(TIMA_ADDRESS)).toBe(0x25);
  });

  it("requests the Timer interrupt through IF after overflow reload", () => {
    const { bus, timer } = makeBus();
    bus.write8(TMA_ADDRESS, 0x73);
    bus.write8(TIMA_ADDRESS, 0xff);
    bus.write8(TAC_ADDRESS, 0x05);
    timer.tick(16);
    expect(bus.read8(TIMA_ADDRESS)).toBe(0);
    expect(bus.read8(0xff0f)).toBe(0xe0);
    timer.tick(4);
    expect(bus.read8(TIMA_ADDRESS)).toBe(0x73);
    expect(bus.read8(0xff0f)).toBe(0xe4);
  });

  it("rejects invalid addresses, writes, and invalid device reads", () => {
    const { bus } = makeBus();
    expect(() => bus.read8(-1)).toThrow(RangeError);
    expect(() => bus.write8(0xc000, 256)).toThrow(RangeError);
    const invalidDevice = createDevice();
    invalidDevice.read8 = vi.fn(() => 256);
    const devices: MemoryBusDevices = {
      cartridge: invalidDevice,
      videoRam: invalidDevice,
      workRam: invalidDevice,
      oam: invalidDevice,
      unusable: invalidDevice,
      io: invalidDevice,
      interruptFlags: invalidDevice,
      highRam: invalidDevice,
      interruptEnable: invalidDevice,
    };
    expect(() => new DmgMemoryBus(devices).read8(0x0000)).toThrow(RangeError);
  });
});
