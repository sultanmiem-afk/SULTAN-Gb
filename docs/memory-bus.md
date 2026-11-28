# Memory Bus

## Purpose

`DmgMemoryBus` is the byte-level access point for the CPU. It decodes a
16-bit address and forwards the request to the hardware device responsible
for that region. Address classification remains centralized in
`src/memory/address-map.ts`.

## Implemented contracts

- `MemoryBus`: CPU-facing `read8(address)` and `write8(address, value)`.
- `MemoryMappedDevice`: device-side byte read/write interface.
- `MemoryBusDevices`: the required device connections for a DMG system.
- `DmgMemoryBus`: validates requests, resolves the target device, and routes
  reads and writes.
- `DmgVideoRam`: concrete 8 KiB VRAM device connected through `videoRam`.
- `DmgWorkRam`: concrete 8 KiB WRAM device connected through `workRam`.
- `DmgOam`: concrete 160-byte OAM device connected through `oam`.
- `DmgHighRam`: concrete 127-byte HRAM device connected through `highRam`.
- `DmgInterruptFlags`: IF device at FF0F connected through `interruptFlags`.
- `DmgInterruptEnable`: IE device at FFFF connected through `interruptEnable`.\n- `DmgIoRegisters`: routes FF00-FF7F except FF0F to mapped register devices or an explicit fallback.

## Routing

| Address range | Target |
| --- | --- |
| 0000-7FFF | Cartridge / MBC |
| 8000-9FFF | VRAM |
| A000-BFFF | Cartridge / MBC RAM window |
| C000-DFFF | WRAM |
| E000-FDFF | WRAM after echo-address translation |
| FE00-FE9F | OAM |
| FEA0-FEFF | Explicit unusable-area device |
| FF00-FF0E | I/O registers |
| FF0F | Interrupt Flags (IF) |
| FF10-FF7F | I/O registers |
| FF80-FFFE | HRAM |
| FFFF | Interrupt Enable (IE) |

The I/O router can be supplied as `io: new DmgIoRegisters(mappings, fallback)`. Its mappings must be non-overlapping, remain within FF00-FF7F, and exclude FF0F. Individual register devices are connected in later implementation steps; the fallback behavior is explicitly supplied rather than guessed.\n\nThe VRAM device can be supplied as `videoRam: new DmgVideoRam()`. It owns
one 8 KiB byte array and receives absolute addresses from the bus. PPU-mode
access restrictions are not implemented yet.

`DmgWorkRam` implements the WRAM slot with one 8 KiB byte array. The bus can
receive it as `workRam: new DmgWorkRam()` when the full device set is assembled.

`DmgOam` implements the OAM slot with 160 bytes representing 40 four-byte
sprite entries. The bus can receive it as `oam: new DmgOam()`. PPU access
restrictions and DMA behavior are not implemented yet.

`DmgHighRam` implements the HRAM slot with one 127-byte array. The bus can
receive it as `highRam: new DmgHighRam()`.

`DmgInterruptFlags` handles FF0F and can be supplied as
`interruptFlags: new DmgInterruptFlags()`. `DmgInterruptEnable` handles FFFF
and can be supplied as `interruptEnable: new DmgInterruptEnable()`. Both
registers expose the five DMG interrupt sources; CPU interrupt dispatch and
IME behavior are deferred to CPU integration.

The cartridge device owns both cartridge windows because the mapper controls
which ROM or external RAM bank is visible. Echo RAM is not a separate memory
allocation: E000-FDFF is translated to C000-DDFF before reaching the WRAM
device.

## Validation

- Addresses must be integers from 0000 through FFFF.
- Write values must be integers from 00 through FF.
- A device read must return an integer from 00 through FF; invalid results
  raise a `RangeError`.
- Invalid addresses and write values raise a `RangeError`.

## Hardware behavior intentionally deferred

The unusable-area device is explicitly injected, so its read/write policy
is not guessed by the bus. PPU access blocking, DMA contention, CPU machine-cycle
timing, remaining I/O register semantics, and cartridge mapper behavior remain
the responsibility of their respective devices or later integration steps.

The bus is synchronous and currently exposes byte operations only. No 16-bit
helpers or CPU timing model are included in this step.
