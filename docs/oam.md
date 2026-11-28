# Object Attribute Memory (OAM)

## Hardware range and layout

The original Game Boy DMG has 160 bytes of OAM:

- Start: `0xFE00`
- End: `0xFE9F` (inclusive)
- Size: `0xA0` bytes (160 bytes)
- Entries: 40 sprites
- Entry size: 4 bytes

Each four-byte entry contains:

| Byte within entry | Meaning |
| --- | --- |
| 0 | Y position |
| 1 | X position |
| 2 | Tile index |
| 3 | Attribute flags |

## Implementation

`src/memory/oam.ts` provides:

- `OAM_START`, `OAM_END`, `OAM_ENTRY_SIZE`, `OAM_ENTRY_COUNT`, and `OAM_SIZE`.
- `DmgOam`, implementing `MemoryMappedDevice`.
- Absolute-address byte reads and writes.
- A single `Uint8Array` backing store of exactly 160 bytes.
- Validation of address range and byte values.

Connect it through the existing bus device set:

```ts
oam: new DmgOam()
```

`DmgMemoryBus` already routes `0xFE00-0xFE9F` to its `oam` device
using absolute addresses.

## Hardware behavior deferred

This is raw OAM storage only. PPU OAM access restrictions, sprite search and
selection, OAM corruption behavior, and DMA transfer timing are not implemented
in this step. They require PPU and DMA integration.

## Manual verification cases (not yet run as automated tests)

- Write `0x12` to `0xFE00`, then read `0xFE00`: expect `0x12`.
- Write `0xA5` to `0xFE9F`, then read `0xFE9F`: expect `0xA5`.
- Write different values to `0xFE00` and `0xFE04`: values remain independent.
- Direct reads/writes at `0xFDFF` or `0xFEA0`: expect `RangeError`.
- Writes with `-1`, `0x100`, `1.5`, or `NaN`: expect `RangeError`.
