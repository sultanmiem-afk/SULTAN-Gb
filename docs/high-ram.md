# High RAM (HRAM)

## Hardware range

- Address range: FF80-FFFE (inclusive)
- Capacity: 127 bytes
- Offset: absolute address minus FF80
- Backing storage: one zero-initialized Uint8Array

The FFFF Interrupt Enable register is not part of HRAM; it has its own
memory-bus region and device slot.

## Implementation

`src/memory/high-ram.ts` exports `DmgHighRam`, which implements
`MemoryMappedDevice`. Its read and write methods accept absolute addresses.
Out-of-range addresses and values that are not integer bytes (00-FF) throw
`RangeError`.

The memory bus can be constructed with
`highRam: new DmgHighRam()` in its `MemoryBusDevices` object.

## Manual verification cases (not an executed automated test suite)

- Write 5A to FF80, then read FF80: expected 5A.
- Write A5 to FFFE, then read FFFE: expected A5.
- Write through the bus at FF80, then read through the bus at FF80: expected
  the same byte.
- Direct reads or writes at FF7F and FFFF: expected RangeError.
- Writes with -1, 100, 1.5, or NaN: expected RangeError.

## Deferred behavior

Interrupt Enable at FFFF is intentionally separate. CPU interrupt timing and
any hardware-specific bus arbitration are outside this memory-device step.
