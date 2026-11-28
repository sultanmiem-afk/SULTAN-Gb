# DMG Work RAM (WRAM)

## Hardware range

- Base address: `0xC000`
- Last address: `0xDFFF`
- Capacity: `0x2000` bytes (8 KiB)
- Implementation: one `Uint8Array` shared by direct WRAM and Echo RAM bus accesses.

## Implementation

`DmgWorkRam` implements `MemoryMappedDevice` and accepts absolute addresses
from C000 through DFFF. It translates each address to an array offset by
subtracting C000.

The Memory Bus already translates Echo RAM addresses E000-FDFF to C000-DDFF
before calling this device. Therefore an access through either window reaches
the same byte; no duplicate echo buffer is allocated.

## Validation cases

| Operation | Expected result |
| --- | --- |
| Write 0x5A to C000, read C000 | 0x5A |
| Write 0xA5 to DFFF, read DFFF | 0xA5 |
| Write C000, read E000 through bus | Same byte |
| Write E000 through bus, read C000 | Same byte |
| Access address BFFF or E000 directly on WRAM device | RangeError |
| Write -1, 0x100, 1.5, or NaN | RangeError |

These are implementation verification cases, not claims that an automated test
suite has been run.

## Scope and hardware notes

This device models storage and address validation only. It does not model
power-on RAM contents, CPU/PPU access restrictions, DMA, or machine-cycle
timing. The 0xDE00-0xDFFF WRAM tail is part of WRAM, but is not included in the
DMG Echo RAM mirror (which ends at DDFF).
