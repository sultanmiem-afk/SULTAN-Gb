/**
 * Nintendo Game Boy DMG memory address map.
 *
 * This module classifies addresses for the Memory Bus. It does not read or
 * write memory itself.
 */

export const ADDRESS_SPACE_SIZE = 0x10000;
export const ADDRESS_MAX = 0xffff;

export type MemoryRegion =
  | "cartridge-rom"
  | "video-ram"
  | "cartridge-ram"
  | "work-ram"
  | "echo-ram"
  | "sprite-attribute-memory"
  | "unusable"
  | "io-registers"
  | "interrupt-flags"
  | "high-ram"
  | "interrupt-enable";

export interface AddressRange {
  readonly start: number;
  readonly end: number;
  readonly region: MemoryRegion;
  readonly description: string;
}

/**
 * Ranges are inclusive. The DMG has a single 8 KiB internal WRAM area;
 * there is no CGB-style WRAM bank switching.
 */
export const ADDRESS_MAP: readonly AddressRange[] = [
  {
    start: 0x0000,
    end: 0x7fff,
    region: "cartridge-rom",
    description: "Cartridge ROM (fixed and switchable ROM windows)",
  },
  {
    start: 0x8000,
    end: 0x9fff,
    region: "video-ram",
    description: "Video RAM (VRAM)",
  },
  {
    start: 0xa000,
    end: 0xbfff,
    region: "cartridge-ram",
    description: "External cartridge RAM / mapper-controlled area",
  },
  {
    start: 0xc000,
    end: 0xdfff,
    region: "work-ram",
    description: "Internal work RAM (WRAM)",
  },
  {
    start: 0xe000,
    end: 0xfdff,
    region: "echo-ram",
    description: "Echo of C000-DDFF",
  },
  {
    start: 0xfe00,
    end: 0xfe9f,
    region: "sprite-attribute-memory",
    description: "Object Attribute Memory (OAM)",
  },
  {
    start: 0xfea0,
    end: 0xfeff,
    region: "unusable",
    description: "Unusable address range",
  },
  {
    start: 0xff00,
    end: 0xff0e,
    region: "io-registers",
    description: "Hardware I/O registers before IF",
  },
  {
    start: 0xff0f,
    end: 0xff0f,
    region: "interrupt-flags",
    description: "Interrupt Flag register (IF)",
  },
  {
    start: 0xff10,
    end: 0xff7f,
    region: "io-registers",
    description: "Hardware I/O registers after IF",
  },
  {
    start: 0xff80,
    end: 0xfffe,
    region: "high-ram",
    description: "High RAM (HRAM)",
  },
  {
    start: 0xffff,
    end: 0xffff,
    region: "interrupt-enable",
    description: "Interrupt Enable register (IE)",
  },
] as const;

/** Reject values that cannot represent a 16-bit Game Boy address. */
export function assertValidAddress(address: number): void {
  if (!Number.isInteger(address) || address < 0 || address > ADDRESS_MAX) {
    throw new RangeError(
      `Invalid Game Boy address: ${address}. Expected an integer from 0x0000 to 0xFFFF.`,
    );
  }
}

/** Return the hardware region containing a 16-bit address. */
export function getMemoryRegion(address: number): MemoryRegion {
  assertValidAddress(address);

  // Ten fixed ranges are small; a linear lookup keeps this map transparent.
  const range = ADDRESS_MAP.find(
    ({ start, end }) => address >= start && address <= end,
  );

  if (!range) {
    // ADDRESS_MAP is intended to cover the complete 16-bit address space.
    throw new Error(`Address map has no region for 0x${address.toString(16)}.`);
  }

  return range.region;
}

/**
 * Translate an echo-RAM address to its WRAM mirror address.
 * Returns null for addresses outside E000-FDFF.
 */
export function getEchoSourceAddress(address: number): number | null {
  assertValidAddress(address);

  if (address < 0xe000 || address > 0xfdff) {
    return null;
  }

  return address - 0x2000;
}

/** Find the descriptive range for an address. */
export function getAddressRange(address: number): AddressRange {
  assertValidAddress(address);

  const range = ADDRESS_MAP.find(
    ({ start, end }) => address >= start && address <= end,
  );

  if (!range) {
    throw new Error(`Address map has no range for 0x${address.toString(16)}.`);
  }

  return range;
}
