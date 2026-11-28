import { describe, expect, it } from "vitest";
import { DmgInterruptFlags, InterruptSource } from "../src/memory/interrupt-flags";
import { DmgJoypad } from "../src/input/joypad";

describe("DMG joypad", () => {
  it("reads active-low direction and action button matrices", () => {
    const flags = new DmgInterruptFlags();
    const joypad = new DmgJoypad(flags);
    joypad.setButton("right", true);
    joypad.write8(0xff00, 0x20);
    expect(joypad.read8(0xff00) & 0x0f).toBe(0x0e);
    joypad.write8(0xff00, 0x10);
    expect(joypad.read8(0xff00) & 0x0f).toBe(0x0f);
    joypad.setButton("a", true);
    joypad.write8(0xff00, 0x10);
    expect(joypad.read8(0xff00) & 0x0f).toBe(0x0e);
  });

  it("requests joypad interrupt on a visible falling edge", () => {
    const flags = new DmgInterruptFlags();
    const joypad = new DmgJoypad(flags);
    joypad.write8(0xff00, 0x20);
    joypad.setButton("a", true);
    expect(flags.isRequested(InterruptSource.Joypad)).toBe(true);
    flags.clear(InterruptSource.Joypad);
    joypad.setButton("a", false);
    expect(flags.isRequested(InterruptSource.Joypad)).toBe(false);
  });

  it("detects button press after its group is selected", () => {
    const flags = new DmgInterruptFlags();
    const joypad = new DmgJoypad(flags);
    joypad.setButton("start", true);
    joypad.write8(0xff00, 0x10);
    expect(flags.isRequested(InterruptSource.Joypad)).toBe(true);
  });
});
