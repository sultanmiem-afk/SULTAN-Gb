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
- [ ] Phase 2 — Memory bus and address map
- [ ] Phase 3 — CPU registers, instruction decoder, and execution
- [ ] Phase 4 — PPU and DMG rendering
- [ ] Phase 5 — Timer, interrupts, DMA, and joypad
- [ ] Phase 6 — APU audio
- [ ] Phase 7 — Cartridge and MBC support
- [ ] Phase 8 — Test ROM compatibility and accuracy
- [ ] Phase 9 — Browser controls, save states, and polish

## Development

Install dependencies with `npm install`, then start the local development server with `npm run dev`.

The production build is intentionally deferred until the implementation phases are complete.
