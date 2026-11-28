import { describe, expect, it } from "vitest";
import { DmgCartridge } from "../src/cartridge/cartridge";

function makeRtcRamRom(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom[0x134] = 0x53; rom[0x135] = 0x41; rom[0x136] = 0x56; rom[0x137] = 0x45;
  rom[0x147] = 0x10; // MBC3 + timer + RAM + battery
  rom[0x148] = 0x00;
  rom[0x149] = 0x03; // 32 KiB RAM
  return rom;
}

describe("cartridge save format", () => {
  it("round-trips RTC registers and external RAM without overlapping bytes", () => {
    const original = new DmgCartridge(makeRtcRamRom());
    original.write8(0x0000, 0x0a);
    original.write8(0x4000, 0x08);
    original.write8(0xa000, 42);
    original.write8(0x4000, 0x00);
    original.write8(0xa123, 0x5a);

    const save = original.exportSave();
    expect(save).toHaveLength(10 + 32 * 1024);

    const restored = new DmgCartridge(makeRtcRamRom());
    restored.importSave(save);
    restored.write8(0x0000, 0x0a);
    restored.write8(0x4000, 0x08);
    expect(restored.read8(0xa000)).toBe(42);
    restored.write8(0x4000, 0x00);
    expect(restored.read8(0xa123)).toBe(0x5a);
  });
});
