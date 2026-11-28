import { describe, expect, it } from "vitest";
import { DmgCartridge } from "../src/cartridge/cartridge";

function makeRomRam(type: 0x08 | 0x09): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom[0x134] = 0x52; rom[0x135] = 0x41; rom[0x136] = 0x4d;
  rom[0x147] = type;
  rom[0x148] = 0x00;
  rom[0x149] = 0x02;
  return rom;
}

describe("ROM plus RAM cartridges", () => {
  it("allows direct external RAM access without an MBC RAM-enable command", () => {
    const cart = new DmgCartridge(makeRomRam(0x08));
    expect(cart.header.mapper).toBe("ROM_ONLY");
    expect(cart.header.ramBytes).toBe(8 * 1024);
    expect(cart.header.battery).toBe(false);
    cart.write8(0xa123, 0x6d);
    expect(cart.read8(0xa123)).toBe(0x6d);
  });

  it("marks type 09 as battery-backed and persists its RAM", () => {
    const cart = new DmgCartridge(makeRomRam(0x09));
    expect(cart.header.battery).toBe(true);
    cart.write8(0xa000, 0x91);
    const restored = new DmgCartridge(makeRomRam(0x09));
    restored.importSave(cart.exportSave());
    expect(restored.read8(0xa000)).toBe(0x91);
  });
});
