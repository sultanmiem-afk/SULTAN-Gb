# 360Boy

**360Boy** is a Nintendo Game Boy DMG emulator written in TypeScript.

## Identity and target

- Product name: 360Boy
- Emulator target: original Nintendo Game Boy (DMG)
- CPU: Sharp LR35902-compatible processor
- Display: 160 × 144 pixels, four DMG shades
- Master clock: 4.194304 MHz
- Core language: TypeScript
- Current frontend: Vite + HTML Canvas

## Project principles

1. Model hardware behavior in small, independently testable modules.
2. Keep CPU, memory, PPU, timer, input, audio, and cartridge logic separated.
3. Require tests for each hardware behavior before marking it complete.
4. Prioritize compatibility and timing accuracy over cosmetic features.
5. Never include copyrighted game ROMs or BIOS files. Test with original homebrew, public-domain test ROMs, or ROMs the user is legally entitled to use.
6. Do not claim full compatibility or cycle accuracy without external conformance evidence.

## Current implementation

- **CPU:** LR35902 register file, ALU, primary and CB-prefixed opcode execution, interrupts, delayed IME, HALT/STOP and HALT bug handling.
- **Memory:** DMG address map, WRAM/HRAM/VRAM/OAM, echo RAM, I/O routing, IF/IE, PPU access restrictions and DMA-aware CPU bus.
- **PPU:** dot-stepped BG/window fetcher and FIFO, progressive framebuffer output, sprite composition and modeled fetch stalls, palettes, LCD modes, VBlank/STAT interrupts.
- **Timing and input:** DIV/TIMA, joypad matrix, OAM DMA, serial internal/external clock modes, interrupts and two-end link cable.
- **Audio:** four DMG channels, frame sequencer, stereo routing, mixer and sampled output.
- **Cartridges:** ROM-only, MBC1, MBC2, MBC3 RTC and MBC5 banking, with battery RAM/RTC save-data import/export.
- **Boot path:** optional 256-byte DMG boot-ROM overlay with FF50 handoff, or direct post-boot initialization.\n- **Browser shell:** ROM and optional boot-ROM loading, keyboard/touch controls, pause/reset and save-data import/export.

## Accuracy and compatibility status

Unit tests verify implemented behaviors but do not establish complete game compatibility or cycle-perfect hardware emulation. CPU instruction timing, PPU bus arbitration and mid-scanline effects, APU hardware quirks, serial edge cases, and mapper corner cases still require further validation against licensed or freely distributable test suites and real game testing.

The first gameplay milestone is to boot and play **Super Mario Land** using a ROM supplied by the user who has the right to use it. A test passing is not equivalent to that milestone.

## Roadmap

- [x] Core project foundation and TypeScript structure
- [x] Memory map, timer, interrupts, joypad and DMA foundations
- [x] CPU instruction implementation and opcode coverage tests
- [x] Initial DMG PPU rendering and streamed pixel pipeline
- [x] Four-channel APU foundation
- [ ] CPU instruction/interrupt conformance and machine-cycle bus timing
- [ ] PPU timing, window/sprite arbitration and mid-scanline behavior
- [ ] APU power, register and channel hardware-quirk validation
- [ ] Cartridge and save-data edge-case validation
- [ ] External test-ROM compatibility suite
- [ ] Super Mario Land boot and gameplay verification
- [ ] Frontend polish, accessibility, and Android packaging
- [ ] Release build only after the implementation and compatibility gates pass

## Development

Install dependencies with `npm install`, then start the development server with `npm run dev`.

Run checks with `npm test` and `npm run typecheck`.

Production builds and Android packaging are intentionally deferred until the planned accuracy and compatibility gates are complete.
