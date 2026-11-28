import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPpuRegisters } from "./registers";
import { OAM_END, OAM_START } from "../memory/oam";
import { VRAM_END, VRAM_START } from "../memory/video-ram";

function assertAddress(address: number, start: number, end: number, label: string): void {
  if (!Number.isInteger(address) || address < start || address > end) {
    throw new RangeError(`Invalid ${label} address: 0x${address.toString(16)}.`);
  }
}

function assertByte(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`Invalid PPU memory byte: ${value}.`);
  }
}

/**
 * CPU-facing VRAM port. The PPU keeps the raw DmgVideoRam reference and can
 * continue fetching during Mode 3; only CPU-bus accesses are restricted.
 */
export class DmgCpuVideoRamAccess implements MemoryMappedDevice {
  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly vram: MemoryMappedDevice,
  ) {}

  read8(address: number): number {
    assertAddress(address, VRAM_START, VRAM_END, "VRAM");
    if (this.registers.lcdEnabled && this.registers.mode === 3) return 0xff;
    return this.vram.read8(address);
  }

  write8(address: number, value: number): void {
    assertAddress(address, VRAM_START, VRAM_END, "VRAM");
    assertByte(value);
    if (this.registers.lcdEnabled && this.registers.mode === 3) return;
    this.vram.write8(address, value);
  }
}

/**
 * CPU-facing OAM port. CPU reads return FF and writes are ignored during
 * OAM search (Mode 2) and pixel transfer (Mode 3). LCD-off access is allowed.
 */
export class DmgCpuOamAccess implements MemoryMappedDevice {
  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly oam: MemoryMappedDevice,
  ) {}

  read8(address: number): number {
    assertAddress(address, OAM_START, OAM_END, "OAM");
    if (this.isBlocked()) return 0xff;
    return this.oam.read8(address);
  }

  write8(address: number, value: number): void {
    assertAddress(address, OAM_START, OAM_END, "OAM");
    assertByte(value);
    if (this.isBlocked()) return;
    this.oam.write8(address, value);
  }

  private isBlocked(): boolean {
    return this.registers.lcdEnabled &&
      (this.registers.mode === 2 || this.registers.mode === 3);
  }
}
