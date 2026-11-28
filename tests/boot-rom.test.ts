import { describe, expect, it } from "vitest";
import { DmgBootRom, DmgBootRomControl } from "../src/boot/boot-rom";
import { DmgCartridge } from "../src/cartridge/cartridge";

function rom(): Uint8Array {
  const image = new Uint8Array(0x8000);
  image.fill(0x42);
  image[0x147] = 0; image[0x148] = 0; image[0x149] = 0;
  return image;
}

describe("DMG boot ROM overlay", () => {
  it("maps boot bytes until FF50 is written nonzero", () => {
    const cartridge = new DmgCartridge(rom());
    const image = new Uint8Array(0x100);
    image.fill(0x31);
    const boot = new DmgBootRom(image, cartridge);
    const control = new DmgBootRomControl(boot);
    expect(boot.read8(0x00)).toBe(0x31);
    expect(boot.read8(0x0100)).toBe(0x42);
    expect(control.read8(0xff50)).toBe(0xfe);
    control.write8(0xff50, 0);
    expect(boot.isEnabled).toBe(true);
    control.write8(0xff50, 1);
    expect(boot.isEnabled).toBe(false);
    expect(boot.read8(0x00)).toBe(0x42);
    expect(control.read8(0xff50)).toBe(0xff);
    control.write8(0xff50, 0);
    expect(boot.isEnabled).toBe(false);
  });

  it("forwards mapper writes while the boot overlay is enabled", () => {
    const cartridge = new DmgCartridge(rom());
    const boot = new DmgBootRom(new Uint8Array(0x100), cartridge);
    boot.write8(0x2000, 1);
    expect(cartridge.read8(0x4000)).toBe(0x42);
  });

  it("requires an exact DMG boot ROM image size", () => {
    const cartridge = new DmgCartridge(rom());
    expect(() => new DmgBootRom(new Uint8Array(255), cartridge)).toThrow(RangeError);
    expect(() => new DmgBootRom(new Uint8Array(0x900), cartridge)).toThrow(RangeError);
  });
});
