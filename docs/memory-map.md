# Game Boy DMG memory map

The CPU exposes a 16-bit address bus, covering **0x0000-0xFFFF** (64 KiB).

| Address range | Region | Notes |
| --- | --- | --- |
| 0000-7FFF | Cartridge ROM | Fixed and switchable ROM windows |
| 8000-9FFF | VRAM | 8 KiB video RAM |
| A000-BFFF | Cartridge RAM | Mapper-controlled external RAM window |
| C000-DFFF | WRAM | 8 KiB internal work RAM on DMG |
| E000-FDFF | Echo RAM | Mirror of C000-DDFF |
| FE00-FE9F | OAM | 160-byte sprite attribute memory |
| FEA0-FEFF | Unusable | Not usable as ordinary memory |
| FF00-FF0E | I/O | Hardware registers before IF |
| FF0F | IF | Interrupt Flag register |
| FF10-FF7F | I/O | Hardware registers after IF |
| FF80-FFFE | HRAM | 127-byte high RAM |
| FFFF | IE | Interrupt Enable register |

## Important DMG details

- The DMG has 8 KiB of internal WRAM and does not have CGB WRAM banking.
- Echo RAM mirrors C000-DDFF at E000-FDFF. The final 0x200 bytes of the echo area are not mapped.
- The cartridge ROM and cartridge RAM windows are controlled by the cartridge and its memory-bank controller (MBC), not by ordinary RAM arrays.
- IF at FF0F records interrupt requests; IE at FFFF enables interrupt sources. Both expose the five DMG interrupt bits.
- This table classifies addresses only. Access restrictions, I/O register behavior, DMA, and PPU timing will be implemented in later steps.

## Address classification verification cases

| Address | Expected region |
| --- | --- |
| 0000 | cartridge-rom |
| 7FFF | cartridge-rom |
| 8000 | video-ram |
| 9FFF | video-ram |
| A000 | cartridge-ram |
| BFFF | cartridge-ram |
| C000 | work-ram |
| DFFF | work-ram |
| E000 | echo-ram |
| FDFF | echo-ram |
| FE00 | sprite-attribute-memory |
| FE9F | sprite-attribute-memory |
| FEA0 | unusable |
| FEFF | unusable |
| FF00 | io-registers |
| FF0E | io-registers |
| FF0F | interrupt-flags |
| FF10 | io-registers |
| FF7F | io-registers |
| FF80 | high-ram |
| FFFE | high-ram |
| FFFF | interrupt-enable |

Echo translation checks:
- E000 -> C000
- F000 -> D000
- FDFF -> DDFF
- DFFF and FE00 -> null

Invalid input checks:
- -1, 0x10000, 1.5, NaN, and Infinity must throw RangeError.
