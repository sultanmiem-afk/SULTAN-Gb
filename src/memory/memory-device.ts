/**
 * Contract for a device that occupies part of the DMG address space.
 *
 * Implementations receive absolute 16-bit CPU-bus addresses. They are
 * responsible for the behavior of their own mapped registers/storage.
 */
export interface MemoryMappedDevice {
  /** Read one byte from an address owned by this device. */
  read8(address: number): number;

  /** Write one byte to an address owned by this device. */
  write8(address: number, value: number): void;
}
