import type { MemoryMappedDevice } from "./memory-device";

export const IO_REGISTER_START = 0xff00;
export const IO_REGISTER_END = 0xff7f;
export const IO_INTERRUPT_FLAGS_ADDRESS = 0xff0f;

export interface IoRegisterMapping {
  readonly start: number;
  readonly end: number;
  readonly device: MemoryMappedDevice;
}

/**
 * Routes DMG I/O register addresses to their owning hardware devices.
 * Unimplemented addresses are delegated to an explicit fallback device;
 * this class does not invent register reset values or hardware behavior.
 */
export class DmgIoRegisters implements MemoryMappedDevice {
  private readonly mappings: readonly IoRegisterMapping[];

  constructor(
    mappings: readonly IoRegisterMapping[],
    private readonly unimplemented: MemoryMappedDevice,
    audio?: MemoryMappedDevice,
  ) {
    const allMappings = audio
      ? [...mappings, { start: 0xff10, end: 0xff3f, device: audio }]
      : [...mappings];
    this.validateMappings(allMappings);
    this.mappings = allMappings;
  }

  read8(address: number): number {
    this.assertIoAddress(address);
    const mapping = this.findMapping(address);
    return (mapping?.device ?? this.unimplemented).read8(address);
  }

  write8(address: number, value: number): void {
    this.assertIoAddress(address);
    this.assertByte(value);
    const mapping = this.findMapping(address);
    (mapping?.device ?? this.unimplemented).write8(address, value);
  }

  private findMapping(address: number): IoRegisterMapping | undefined {
    return this.mappings.find(
      ({ start, end }) => address >= start && address <= end,
    );
  }

  private validateMappings(mappings: readonly IoRegisterMapping[]): void {
    for (const mapping of mappings) {
      if (
        !Number.isInteger(mapping.start) ||
        !Number.isInteger(mapping.end) ||
        mapping.start < IO_REGISTER_START ||
        mapping.end > IO_REGISTER_END ||
        mapping.start > mapping.end ||
        (mapping.start <= IO_INTERRUPT_FLAGS_ADDRESS &&
          mapping.end >= IO_INTERRUPT_FLAGS_ADDRESS)
      ) {
        throw new RangeError(
          `Invalid I/O mapping: 0x${mapping.start.toString(16)}-0x${mapping.end.toString(16)}.`,
        );
      }
    }

    const sorted = [...mappings].sort((a, b) => a.start - b.start);
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index].start <= sorted[index - 1].end) {
        throw new RangeError("I/O register mappings must not overlap.");
      }
    }
  }

  private assertIoAddress(address: number): void {
    if (
      !Number.isInteger(address) ||
      address < IO_REGISTER_START ||
      address > IO_REGISTER_END ||
      address === IO_INTERRUPT_FLAGS_ADDRESS
    ) {
      throw new RangeError(
        `Invalid I/O address: 0x${address.toString(16)}. Expected FF00-FF7F except FF0F.`,
      );
    }
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(
        `Invalid I/O byte: ${value}. Expected an integer from 0x00 to 0xFF.`,
      );
    }
  }
}
