import { describe, expect, it } from "vitest";
import { DmgCartridge } from "../src/cartridge/cartridge";

function makeRom(banks: number, type: number, ramCode = 0): Uint8Array {
  const rom = new Uint8Array(banks * 0x4000);
  for (let bank = 0; bank < banks; bank += 1) {
    rom.fill(bank & 0xff, bank * 0x4000, (bank + 1) * 0x4000);
  }
  rom[0x134] = 0x53; rom[0x135] = 0x47; rom[0x136] = 0x42;
  rom[0x147] = type;
  const sizeCodes: Record<number, number> = {
    2: 0, 4: 1, 8: 2, 16: 3, 32: 4, 64: 5,
    128: 6, 256: 7, 512: 8,
  };
  rom[0x148] = sizeCodes[banks];
  rom[0x149] = ramCode;
  return rom;
}

describe("MBC3 cartridge", () => {
  it("switches seven-bit ROM banks and remaps bank zero to one", () => {
    const cart = new DmgCartridge(makeRom(8, 0x11));
    cart.write8(0x2000, 3);
    expect(cart.read8(0x4000)).toBe(3);
    cart.write8(0x2000, 0);
    expect(cart.read8(0x4000)).toBe(1);
    expect(cart.header.mapper).toBe("MBC3");
  });

  it("banks external RAM and ignores writes while disabled", () => {
    const cart = new DmgCartridge(makeRom(4, 0x13, 3));
    cart.write8(0xa000, 0x11);
    expect(cart.read8(0xa000)).toBe(0xff);
    cart.write8(0x0000, 0x0a);
    cart.write8(0x4000, 1);
    cart.write8(0xa000, 0x22);
    cart.write8(0x4000, 0);
    cart.write8(0xa000, 0x33);
    cart.write8(0x4000, 1);
    expect(cart.read8(0xa000)).toBe(0x22);
    cart.write8(0x0000, 0);
    expect(cart.read8(0xa000)).toBe(0xff);
  });

  it("latches and advances the five RTC registers", () => {
    const cart = new DmgCartridge(makeRom(2, 0x10, 3));
    cart.write8(0x0000, 0x0a);
    cart.write8(0x4000, 0x08);
    cart.write8(0xa000, 58);
    cart.write8(0x4000, 0x09);
    cart.write8(0xa000, 59);
    cart.write8(0x4000, 0x0a);
    cart.write8(0xa000, 23);
    cart.tickRtc(2);
    cart.write8(0x6000, 0);
    cart.write8(0x6000, 1);
    cart.write8(0x4000, 0x08);
    expect(cart.read8(0xa000)).toBe(0);
    cart.write8(0x4000, 0x09);
    expect(cart.read8(0xa000)).toBe(0);
    cart.write8(0x4000, 0x0a);
    expect(cart.read8(0xa000)).toBe(0);
  });

  it("honors the RTC halt bit", () => {
    const cart = new DmgCartridge(makeRom(2, 0x0f));
    cart.write8(0x0000, 0x0a);
    cart.write8(0x4000, 0x0c);
    cart.write8(0xa000, 0x40);
    cart.tickRtc(120);
    cart.write8(0x6000, 0);
    cart.write8(0x6000, 1);
    cart.write8(0x4000, 0x08);
    expect(cart.read8(0xa000)).toBe(0);
  });
});

describe("MBC5 cartridge", () => {
  it("supports the ninth ROM bank bit and bank zero", () => {
    const cart = new DmgCartridge(makeRom(512, 0x19));
    cart.write8(0x2000, 0);
    cart.write8(0x3000, 1);
    expect(cart.read8(0x4000)).toBe(0);
    cart.write8(0x2000, 1);
    expect(cart.read8(0x4000)).toBe(1);
    cart.write8(0x3000, 0);
    expect(cart.read8(0x4000)).toBe(1);
    expect(cart.header.mapper).toBe("MBC5");
  });

  it("selects up to sixteen RAM banks and persists save data", () => {
    const cart = new DmgCartridge(makeRom(4, 0x1b, 4));
    cart.write8(0x0000, 0x0a);
    cart.write8(0x4000, 7);
    cart.write8(0xa123, 0x7b);
    const save = cart.exportSave();

    const restored = new DmgCartridge(makeRom(4, 0x1b, 4));
    restored.importSave(save);
    restored.write8(0x0000, 0x0a);
    restored.write8(0x4000, 7);
    expect(restored.read8(0xa123)).toBe(0x7b);
    expect(restored.header.battery).toBe(true);
  });

  it("rejects incompatible save blobs", () => {
    const cart = new DmgCartridge(makeRom(4, 0x1a, 3));
    expect(() => cart.importSave(new Uint8Array(4))).toThrow(RangeError);
  });
});
