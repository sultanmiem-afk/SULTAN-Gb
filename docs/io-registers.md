# DMG I/O Register Routing

## Address range

The general I/O register region is FF00-FF7F, excluding FF0F. FF0F is
handled by the dedicated Interrupt Flag device.

## Implementation

`src/memory/io-registers.ts` exports:

- `DmgIoRegisters`: routes byte reads and writes to mapped register devices.
- `IoRegisterMapping`: inclusive address range and owning device.
- `IO_REGISTER_START` / `IO_REGISTER_END`: FF00 and FF7F.

The constructor accepts a list of non-overlapping address mappings and an
explicit fallback `MemoryMappedDevice` for addresses whose hardware behavior
has not yet been implemented. Both mapped devices and the fallback receive
absolute CPU addresses.

Mappings are validated at construction: they must remain inside FF00-FF7F,
must not include FF0F, and must not overlap. Reads and writes outside the
general I/O range (or at FF0F) throw RangeError. Writes also validate byte
values.

## Important scope boundary

This step implements I/O address dispatch only. It does not claim that
individual DMG registers are implemented. Joypad (FF00), serial (FF01-FF02),
timer (FF04-FF07), sound (FF10-FF3F), LCD/PPU (FF40-FF4B), DMA (FF46),
and boot-ROM control (FF50) will be connected to their real devices in
subsequent steps. CGB-only registers and unused-address behavior must be
handled deliberately rather than treated as ordinary writable RAM.

## Manual verification cases (not an executed automated test suite)

- A mapping for FF00-FF00 receives reads/writes at FF00.
- An unmapped address is delegated to the supplied fallback device.
- A mapping that includes FF0F is rejected.
- A mapping outside FF00-FF7F is rejected.
- Overlapping mappings are rejected.
- Direct access to FF0F through this class is rejected.
- Writes with -1, 100, 1.5, or NaN are rejected.


## APU integration

The `DmgIoRegisters` constructor accepts an optional third `audio` device.
When supplied, it automatically maps FF10-FF3F to that device. The APU owns
the sound-register window, including NR50-NR52 and wave RAM; unimplemented
register holes are delegated to the APU's explicit fallback device.
