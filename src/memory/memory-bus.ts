import { getMemoryRegion } from "./address-map";
import type { MemoryRegion } from "./address-map";
import type { MemoryMappedDevice } from "./memory-device";
import { DmgPpuRegisters } from "../ppu/registers";
import { DmgCpuOamAccess, DmgCpuVideoRamAccess } from "../ppu/cpu-memory-access";

/** Public byte-level interface exposed to the CPU and other bus clients. */
export interface MemoryBus {
  read8(address: number): number;
  write8(address: number, value: number): void;
}

/** Connects an inclusive absolute address range to one device. */
export interface MemoryBusMapping {
  readonly start: number;
  readonly end: number;
  readonly device: MemoryMappedDevice;
}

/** Hardware devices connected to the original Game Boy DMG bus. */
export interface MemoryBusDevices {
  /** Owns both 0000-7FFF ROM and A000-BFFF external RAM windows. */
  readonly cartridge: MemoryMappedDevice;
  readonly videoRam: MemoryMappedDevice;
  readonly workRam: MemoryMappedDevice;
  readonly oam: MemoryMappedDevice;
  readonly unusable: MemoryMappedDevice;
  readonly io: MemoryMappedDevice;
  readonly interruptFlags: MemoryMappedDevice;
  readonly highRam: MemoryMappedDevice;
  readonly interruptEnable: MemoryMappedDevice;
}

function assertValidByte(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(
      `Invalid byte value: ${value}. Expected an integer from 0x00 to 0xFF.`,
    );
  }
}

function assertDeviceByte(value: number, address: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(
      `Device returned an invalid byte ${value} for address 0x${address.toString(16).padStart(4, "0")}.`,
    );
  }

  return value;
}

/**
 * Routes CPU byte accesses to the device assigned to each DMG address region.
 *
 * This class handles address decoding and echo-RAM aliasing. When PPU
 * registers are supplied, CPU VRAM/OAM restrictions are applied automatically;
 * PPU rendering continues to use the raw memory devices. DMA contention and
 * CPU timing remain separate integration stages.
 */
export class DmgMemoryBus implements MemoryBus {
  private readonly cpuVideoRam: MemoryMappedDevice;
  private readonly cpuOam: MemoryMappedDevice;

  constructor(private readonly devices: MemoryBusDevices, ppuRegisters?: DmgPpuRegisters) {
    this.cpuVideoRam = ppuRegisters
      ? new DmgCpuVideoRamAccess(ppuRegisters, devices.videoRam)
      : devices.videoRam;
    this.cpuOam = ppuRegisters
      ? new DmgCpuOamAccess(ppuRegisters, devices.oam)
      : devices.oam;
  }

  read8(address: number): number {
    const region = getMemoryRegion(address);
    const device = this.resolveDevice(region);
    const deviceAddress = region === "echo-ram" ? address - 0x2000 : address;
    return assertDeviceByte(device.read8(deviceAddress), address);
  }

  /** DMA reads bypass CPU-only PPU access gates while retaining address decoding. */
  read8ForDma(address: number): number {
    const region = getMemoryRegion(address);
    const device = region === "video-ram" ? this.devices.videoRam
      : region === "sprite-attribute-memory" ? this.devices.oam
      : this.resolveDevice(region);
    const deviceAddress = region === "echo-ram" ? address - 0x2000 : address;
    return assertDeviceByte(device.read8(deviceAddress), address);
  }

  write8(address: number, value: number): void {
    assertValidByte(value);
    const region = getMemoryRegion(address);
    const device = this.resolveDevice(region);
    const deviceAddress = region === "echo-ram" ? address - 0x2000 : address;
    device.write8(deviceAddress, value);
  }

  private resolveDevice(region: MemoryRegion): MemoryMappedDevice {
    switch (region) {
      case "cartridge-rom":
      case "cartridge-ram": return this.devices.cartridge;
      case "video-ram": return this.cpuVideoRam;
      case "work-ram":
      case "echo-ram": return this.devices.workRam;
      case "sprite-attribute-memory": return this.cpuOam;
      case "unusable": return this.devices.unusable;
      case "io-registers": return this.devices.io;
      case "interrupt-flags": return this.devices.interruptFlags;
      case "high-ram": return this.devices.highRam;
      case "interrupt-enable": return this.devices.interruptEnable;
      default: {
        const exhaustiveRegion: never = region;
        throw new Error(`Unsupported memory region: ${exhaustiveRegion}`);
      }
    }
  }
}
