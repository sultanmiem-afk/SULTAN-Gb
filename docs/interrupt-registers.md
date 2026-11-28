# DMG Interrupt Registers

## Register map

| Register | Address | Purpose |
| --- | --- | --- |
| IF (Interrupt Flag) | FF0F | Records interrupt requests |
| IE (Interrupt Enable) | FFFF | Enables individual interrupt sources |

Both registers expose five implemented interrupt bits. Bits 5-7 read as one
on DMG; writes only change bits 0-4.

## Interrupt bit assignments

| Bit | Source |
| --- | --- |
| 0 | VBlank |
| 1 | LCD STAT |
| 2 | Timer |
| 3 | Serial |
| 4 | Joypad |

## Implementation

- `src/memory/interrupt-flags.ts` exports `DmgInterruptFlags` and
  `InterruptSource`. It supports bus reads/writes plus request, clear,
  isRequested, and getPendingMask operations.
- `src/memory/interrupt-enable.ts` exports `DmgInterruptEnable`. It
  supports bus reads/writes plus enable, disable, isEnabled, and
  getEnabledMask operations.
- The Memory Bus routes FF0F through its dedicated `interruptFlags` device
  slot and FFFF through its existing `interruptEnable` slot.

## Manual verification cases (not an executed automated test suite)

- Reset IF and read FF0F: expected E0.
- Request VBlank: IF low bit 0 becomes set.
- Request Timer: IF low bit 2 becomes set.
- Clear VBlank: only bit 0 is cleared.
- Write 1F to IF: low five bits become 1F; upper bits still read as one.
- Reset IE and read FFFF: expected E0.
- Enable Joypad: IE low bit 4 becomes set.
- Write FF to IE: low five bits become 1F; upper bits read as one.
- Accessing either register through the wrong direct address throws RangeError.

## Deferred behavior

These registers only store request and enable state. CPU IME (the global
interrupt master enable), interrupt priority dispatch, interrupt servicing,
stack pushes, and cycle timing belong to CPU/system integration and are not
implemented in this step.
