import type { MemoryMappedDevice } from "./memory-device";

/**
 * Public byte-level interface exposed to the CPU and other bus clients.
 * Addresses are 16-bit; values are 8-bit.
 */
export interface MemoryBus {
  read8(address: number): number;
  write8(address: number, value: number): void;
}

/**
 * Connects one address-map region to the device that implements it.
 *
 * The range is inclusive and uses absolute Game Boy addresses. Echo RAM
 * should be translated to its WRAM source rather than backed by a second
 * independent device.
 */
export interface MemoryBusMapping {
  readonly start: number;
  readonly end: number;
  readonly device: MemoryMappedDevice;
}

/**
 * Device slots planned for the DMG bus.
 *
 * This is an architectural contract only: no storage, routing, access
 * restrictions, or hardware behavior is implemented in this step.
 */
export interface MemoryBusDevices {
  readonly cartridge: MemoryMappedDevice;
  readonly videoRam: MemoryMappedDevice;
  readonly workRam: MemoryMappedDevice;
  readonly oam: MemoryMappedDevice;
  readonly io: MemoryMappedDevice;
  readonly highRam: MemoryMappedDevice;
  readonly interruptEnable: MemoryMappedDevice;
}
