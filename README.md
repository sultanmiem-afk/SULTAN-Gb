# POCKET-DMG

A Nintendo Game Boy (DMG) emulator written from scratch in TypeScript.

## Target

- Hardware: original Nintendo Game Boy DMG only
- CPU: Sharp LR35902-compatible CPU
- Display: 160 × 144 pixels, four DMG shades
- Clock: approximately 4.194304 MHz
- Language: TypeScript
- Browser shell: Vite + HTML Canvas

## Project principles

1. Implement hardware behavior in small, independently testable modules.
2. Keep CPU, memory, PPU, timer, input, audio, and cartridge logic separate.
3. Validate behavior with documented tests before moving to the next subsystem.
4. Do not run production builds until the planned implementation phases are complete.
5. Do not include copyrighted game ROMs or BIOS files in this repository. Use homebrew or legally obtained test ROMs.

## Roadmap

- [x] Phase 1 — Project foundation and source layout
- [x] Phase 2 — Memory bus and address map
- [ ] Phase 3 — CPU registers, instruction decoder, and execution
- [ ] Phase 4 — PPU and DMG rendering
- [x] Phase 5 — Timer, interrupts, DMA, and joypad
- [x] Phase 6 — APU audio
- [x] Phase 7 — Cartridge and MBC support (ROM-only, MBC1, MBC3, MBC5)
- [ ] Phase 8 — Test ROM compatibility and accuracy
- [ ] Phase 9 — Browser controls, save states, and polish


## Implemented subsystems

- **Memory:** DMG address decoder, WRAM/HRAM/VRAM/OAM, echo RAM, I/O routing, IF/IE and CPU access gates.
- **CPU:** LR35902 register file, ALU, primary and CB-prefixed opcode decoder, interrupt dispatch, EI delay, HALT/STOP and HALT bug handling. ROM test-suite accuracy is not yet certified.
- **PPU:** DMG tile maps, dot-stepped BG/window fetcher and FIFO, progressive framebuffer output, sprite composition and alignment-based fetch stalls, palettes, LCD modes, VBlank/STAT interrupts and mode-dependent CPU VRAM/OAM access. Exact bus arbitration and mid-scanline register effects remain accuracy work.
- **Timing/input:** DIV/TIMA, joypad matrix, OAM DMA and CPU HRAM-only bus access during DMA; serial shift register with internal/external clock modes and interrupt.
- **Audio:** Four DMG channels, frame sequencer, stereo routing, mixer and sampled output.
- **Cartridges:** ROM-only, MBC1, MBC2, MBC3 RTC and MBC5 bank selection; battery RAM/RTC save-data import/export.
- **Browser shell:** ROM file loading, keyboard/touch controls, pause/reset and cartridge save-data import/export.

## Accuracy status

Passing unit tests validates the implemented behaviors in isolation; it does not establish full game compatibility or cycle-perfect hardware emulation. The CPU, PPU timing, serial-link behavior, and cartridge edge cases still require external test-ROM coverage. Production build remains deferred until those phases are complete.

## Development

Install dependencies with `npm install`, then start the local development server with `npm run dev`.

The production build is intentionally deferred until the implementation phases are complete.
