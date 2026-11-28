# Video RAM (VRAM)

## Hardware range

The original Game Boy DMG has 8 KiB of video RAM:

- Start: `0x8000`
- End: `0x9FFF` (inclusive)
- Size: `0x2000` bytes (8192 bytes)

VRAM stores graphics data, including tile patterns and background/window tile maps.

## Implementation

`src/memory/video-ram.ts` provides:

- `VRAM_START`, `VRAM_END`, and `VRAM_SIZE` constants.
- `DmgVideoRam`, implementing `MemoryMappedDevice`.
- Absolute-address `read8(address)` and `write8(address, value)` operations.
- Address-range and byte-value validation.
- A single `Uint8Array` backing store of exactly 8192 bytes.

Connect the device through the existing bus device set:

```ts
videoRam: new DmgVideoRam()
```

`DmgMemoryBus` already forwards the `0x8000-0x9FFF` range to its
`videoRam` device using the original absolute address.

## PPU access restrictions

This memory device does not yet block CPU access during PPU modes 3 or other
restricted periods. That behavior is intentionally deferred until the PPU
implementation exposes its current mode and can enforce the hardware rules
at the correct integration layer.

## Manual verification cases (not yet run as automated tests)

- Write `0x5A` to `0x8000`, then read `0x8000`: expect `0x5A`.
- Write `0xA5` to `0x9FFF`, then read `0x9FFF`: expect `0xA5`.
- Write to `0x8000` and `0x9FFF`: values remain independent.
- Direct reads/writes at `0x7FFF` or `0xA000`: expect `RangeError`.
- Writes with `-1`, `0x100`, `1.5`, or `NaN`: expect `RangeError`.
