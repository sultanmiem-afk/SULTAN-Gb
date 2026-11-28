import { describe, expect, it } from "vitest";
import { DmgCartridge } from "../src/cartridge/cartridge";

function makeRom(banks: number, type: number, ramCode = 0): Uint8Array {
  const rom = new Uint8Array(banks * 0x4000);
  for (let bank = 0; bank < banks; bank += 1) rom.fill(bank & 0xff, bank * 0x4000, (bank + 1) * 0x4000);
  rom[0x134] = 0x54; rom[0x135] = 0x45; rom[0x136] = 0x53; rom[0x137] = 0x54;
  rom[0x147] = type;
  rom[0x148] = ({2:0,4:1,8:2,16:3,32:4,64:5,128:6,256:7,512:8} as Record<number,number>)[banks] ?? 0;
  rom[0x149] = ramCode;
  return rom;
}

describe("DMG cartridge", () => {
  it("maps ROM-only fixed and switchable banks", () => {
    const cart = new DmgCartridge(makeRom(2, 0x00));
    expect(cart.header.title).toBe("TEST");
    expect(cart.read8(0x0000)).toBe(0);
    expect(cart.read8(0x4000)).toBe(1);
    cart.write8(0x2000, 7);
    expect(cart.read8(0x4000)).toBe(1);
  });

  it("keeps ROM-only external RAM accessible without an enable register", () => {
    const cart = new DmgCartridge(makeRom(2, 0x08, 2));
    cart.write8(0xa123, 0x6d);
    expect(cart.read8(0xa123)).toBe(0x6d);
  });

  it("switches MBC1 ROM banks and remaps forbidden bank zero", () => {
    const cart = new DmgCartridge(makeRom(4, 0x01));
    cart.write8(0x2000, 2);
    expect(cart.read8(0x4000)).toBe(2);
    cart.write8(0x2000, 0);
    expect(cart.read8(0x4000)).toBe(1);
    cart.write8(0x4000, 1);
    expect(cart.read8(0x4000)).toBe(1);
  });

  it("enables and banks MBC1 external RAM", () => {
    const cart = new DmgCartridge(makeRom(4, 0x03, 3));
    expect(cart.read8(0xa000)).toBe(0xff);
    cart.write8(0x0000, 0x0a);
    cart.write8(0xa000, 0x42);
    expect(cart.read8(0xa000)).toBe(0x42);
    cart.write8(0x6000, 1);
    cart.write8(0x4000, 1);
    cart.write8(0xa000, 0x99);
    expect(cart.read8(0xa000)).toBe(0x99);
    cart.write8(0x4000, 0);
    expect(cart.read8(0xa000)).toBe(0x42);
  });

  it("exports and restores save RAM", () => {
    const cart = new DmgCartridge(makeRom(2, 0x03, 2));
    cart.write8(0x0000, 0x0a);
    cart.write8(0xa123, 0x5a);
    const save = cart.exportRam();
    const restored = new DmgCartridge(makeRom(2, 0x03, 2));
    restored.importRam(save);
    restored.write8(0x0000, 0x0a);
    expect(restored.read8(0xa123)).toBe(0x5a);
  });

  it("supports MBC2 address-line banking and 512x4-bit mirrored RAM", () => {
    const cart = new DmgCartridge(makeRom(4, 0x05));
    cart.write8(0x2100, 2);
    expect(cart.read8(0x4000)).toBe(2);
    cart.write8(0x0000, 0x0a);
    cart.write8(0xa000, 0xab);
    expect(cart.read8(0xa000)).toBe(0xfb);
    expect(cart.read8(0xa200)).toBe(0xfb);
    cart.write8(0x0000, 0);
    expect(cart.read8(0xa000)).toBe(0xff);
  });

  it("switches MBC3 ROM banks and latches its RTC registers", () => {
    const cart = new DmgCartridge(makeRom(4, 0x0f));
    cart.write8(0x2000, 2);
    expect(cart.read8(0x4000)).toBe(2);
    cart.write8(0x0000, 0x0a);
    cart.tickRtc(65);
    cart.write8(0x6000, 0);
    cart.write8(0x6000, 1);
    cart.write8(0x4000, 0x08);
    expect(cart.read8(0xa000)).toBe(5);
    cart.write8(0x4000, 0x09);
    expect(cart.read8(0xa000)).toBe(1);
  });

  it("supports the ninth MBC5 ROM bank bit", () => {
    const rom = new Uint8Array(512 * 0x4000);
    for (let bank = 0; bank < 512; bank += 1) rom.fill((bank >>> 8) & 0xff, bank * 0x4000, (bank + 1) * 0x4000);
    rom[0x147] = 0x19; rom[0x148] = 0x08; rom[0x149] = 0;
    const cart = new DmgCartridge(rom);
    expect(cart.read8(0x4000)).toBe(0);
    cart.write8(0x3000, 1);
    expect(cart.read8(0x4000)).toBe(1);
  });

  it("rejects unsupported and truncated cartridge images", () => {
    expect(() => new DmgCartridge(new Uint8Array(0x100))).toThrow(RangeError);
    const bad = makeRom(2, 0x20);
    expect(() => new DmgCartridge(bad)).toThrow(RangeError);
    const truncated = makeRom(4, 0x01).slice(0, 0x8000);
    expect(() => new DmgCartridge(truncated)).toThrow(RangeError);
  });
});
