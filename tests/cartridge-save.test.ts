import { describe, expect, it } from "vitest";
import { DmgCartridge } from "../src/cartridge/cartridge";

function makeMbc3Rom(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom[0x147] = 0x10; // MBC3 + timer + RAM + battery
  rom[0x148] = 0x00; // 2 ROM banks
  rom[0x149] = 0x02; // 8 KiB external RAM
  return rom;
}

describe("cartridge battery saves", () => {
  it("round-trips external RAM and MBC3 RTC registers", () => {
    const original = new DmgCartridge(makeMbc3Rom());
    original.write8(0x0000, 0x0a); // Enable external RAM/RTC.
    original.write8(0x4000, 0x00); // Select RAM bank 0.
    original.write8(0xa123, 0x5a);

    original.write8(0x4000, 0x08); // Select RTC seconds.
    original.write8(0xa000, 58);
    original.tickRtc(3);

    const save = original.exportSave();
    expect(save).toHaveLength(10 + 8 * 1024);

    const restored = new DmgCartridge(makeMbc3Rom());
    restored.importSave(save);
    restored.write8(0x0000, 0x0a);
    restored.write8(0x4000, 0x00);
    expect(restored.read8(0xa123)).toBe(0x5a);

    restored.write8(0x4000, 0x08);
    expect(restored.read8(0xa000)).toBe(1);
  });

  it("rejects corrupt, unsupported-version, and incompatible save blobs", () => {
    const cartridge = new DmgCartridge(makeMbc3Rom());
    expect(() => cartridge.importSave(new Uint8Array(4))).toThrow(/Invalid or incompatible/);

    const corrupt = cartridge.exportSave();
    corrupt[0] ^= 0xff;
    expect(() => cartridge.importSave(corrupt)).toThrow(/Invalid or incompatible/);

    const unsupportedVersion = cartridge.exportSave();
    unsupportedVersion[4] = 2;
    expect(() => cartridge.importSave(unsupportedVersion)).toThrow(/Invalid or incompatible/);

    const noRamRom = makeMbc3Rom();
    noRamRom[0x147] = 0x11; // MBC3 without RAM or battery.
    noRamRom[0x149] = 0x00;
    const noRam = new DmgCartridge(noRamRom);
    expect(() => noRam.importSave(cartridge.exportSave())).toThrow(/Invalid or incompatible/);
  });
});
