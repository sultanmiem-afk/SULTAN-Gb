# Memory Bus architecture

## Purpose

The Memory Bus is the single byte-level access point used by the CPU. It
routes each 16-bit address to the hardware device responsible for that range.
The address classification itself remains in
`src/memory/address-map.ts`.

## Contracts added in this step

- `MemoryBus`: exposes `read8(address)` and `write8(address, value)`.
- `MemoryMappedDevice`: device-side byte read/write contract. Devices receive
  absolute addresses within their assigned range.
- `MemoryBusMapping`: inclusive address range connected to one device.
- `MemoryBusDevices`: named device slots for the DMG hardware.

## Routing plan

| Address range | Bus target |
| --- | --- |
| 0000-7FFF | Cartridge / MBC |
| 8000-9FFF | VRAM device |
| A000-BFFF | Cartridge / MBC RAM window |
| C000-DFFF | WRAM device |
| E000-FDFF | WRAM device after echo-address translation |
| FE00-FE9F | OAM device |
| FEA0-FEFF | Unusable-area bus behavior (to be specified) |
| FF00-FF7F | I/O register device |
| FF80-FFFE | HRAM device |
| FFFF | Interrupt Enable register |

The cartridge slot owns both cartridge windows because ROM/RAM visibility is
controlled by the cartridge mapper. Echo RAM is not a separate allocation:
it aliases WRAM after translating E000-FDFF to C000-DDFF.

## Rules for the implementation step

1. Validate addresses as integers in the range 0000-FFFF.
2. Validate write values as bytes in the range 00-FF.
3. Route reads and writes using the address map and device mappings.
4. Keep device-specific behavior inside each device, not in the CPU.
5. Do not invent final behavior for unusable addresses, PPU access blocking,
   DMA contention, or I/O registers here. Those rules need dedicated hardware
   implementation and tests.
6. Keep the bus synchronous for now; timing and machine-cycle scheduling belong
   to later CPU/PPU integration.

## Scope

This step defines interfaces and responsibilities only. It does not yet
implement a functioning bus, RAM arrays, cartridge mapper, I/O registers,
DMA, or access timing. No build or automated tests have been run.
