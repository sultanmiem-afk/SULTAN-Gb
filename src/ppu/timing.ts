import { DmgInterruptFlags, InterruptSource } from "../memory/interrupt-flags";
import { DmgPpuRegisters } from "./registers";
import { DmgPpuScanlineRenderer } from "./scanline-renderer";

const DOTS_PER_LINE = 456;
const OAM_MODE_DOTS = 80;
const TRANSFER_END_DOT = 252;
const VISIBLE_LINES = 144;
const TOTAL_LINES = 154;

/**
 * DMG LCD timing core.
 *
 * Advances in PPU dots (one dot per 4.194304 MHz clock). The renderer is
 * attached at the Mode-3/Mode-0 boundary so visible scanlines are produced
 * by the same PPU clock that controls LCD modes and interrupts.
 *
 * Mode 3 uses the 172-dot baseline plus measured BG/window fetch work and
 * an alignment-based sprite-fetch estimate. Exact per-dot arbitration and
 * mid-scanline register effects remain accuracy work.
 */
export class DmgPpuTiming {
  private dotInLine = 0;
  private lcdWasEnabled = false;
  private statInterruptLine = false;
  private windowLine = 0;
  private frameCount = 0;
  private mode3EndDot = TRANSFER_END_DOT;
  private mode3SpritePenalty = 0;

  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly interrupts: DmgInterruptFlags,
    private readonly renderer?: DmgPpuScanlineRenderer,
  ) {}

  get currentDot(): number {
    return this.dotInLine;
  }

  /** Number of completed visible frames, incremented when VBlank begins. */
  get frame(): number {
    return this.frameCount;
  }

  /** Advance the PPU by an integer number of LCD dots. */
  step(dots: number): void {
    if (!Number.isInteger(dots) || dots < 0) {
      throw new RangeError(`Invalid PPU dot count: ${dots}.`);
    }

    this.synchronizeLcdState();
    if (!this.lcdWasEnabled) return;

    // STAT enable bits and LYC can be changed by the CPU between PPU steps.
    this.updateStatInterruptLine();
    if (dots === 0) return;

    let remaining = dots;
    while (remaining > 0) {
      const line = this.registers.ly;

      // Mode 3 is advanced dot-by-dot so FIFO output reaches the framebuffer
      // at the actual pixel position rather than being rendered ahead of time.
      if (line < VISIBLE_LINES && this.registers.mode === 3 && this.renderer) {
        this.dotInLine += 1;
        remaining -= 1;
        const complete = this.renderer.stepScanlineDot();
        if (complete) {
          if (this.mode3EndDot < 0) {
            this.mode3EndDot = Math.max(TRANSFER_END_DOT, this.dotInLine) + this.mode3SpritePenalty;
          }
          if (this.dotInLine >= this.mode3EndDot) this.finishMode3();
        }
        if (this.dotInLine >= DOTS_PER_LINE && this.registers.mode === 3) {
          throw new Error("PPU Mode 3 exceeded the visible scanline budget.");
        }
        continue;
      }

      const nextBoundary =
        line >= VISIBLE_LINES
          ? DOTS_PER_LINE
          : this.dotInLine < OAM_MODE_DOTS
            ? OAM_MODE_DOTS
            : this.dotInLine < this.mode3EndDot
              ? this.mode3EndDot
              : DOTS_PER_LINE;

      const advance = Math.min(remaining, nextBoundary - this.dotInLine);
      this.dotInLine += advance;
      remaining -= advance;

      if (this.dotInLine === nextBoundary) this.handleBoundary(nextBoundary);
    }
  }

  private synchronizeLcdState(): void {
    const enabled = this.registers.lcdEnabled;
    if (enabled === this.lcdWasEnabled) return;

    this.lcdWasEnabled = enabled;
    this.dotInLine = 0;
    this.windowLine = 0;
    this.mode3EndDot = TRANSFER_END_DOT;
    this.mode3SpritePenalty = 0;
    this.renderer?.abortScanline();

    if (enabled) {
      this.registers.setScanline(0);
      this.registers.setMode(2);
      this.updateStatInterruptLine();
    } else {
      this.registers.setScanline(0);
      this.registers.setMode(0);
      // LCD disable drops the STAT signal; it must rise again after re-enable.
      this.statInterruptLine = false;
    }
  }

  private handleBoundary(boundary: number): void {
    if (boundary === OAM_MODE_DOTS) {
      const line = this.registers.ly;
      if (line < VISIBLE_LINES && this.renderer) {
        this.mode3SpritePenalty = this.renderer.measureSpriteFetchPenalty(line);
        this.renderer.beginScanline(line, this.windowLine);
        // The end dot is set once the streaming pixel pipeline emits X=159.
        this.mode3EndDot = -1;
      } else {
        this.mode3EndDot = TRANSFER_END_DOT;
      }
      this.registers.setMode(3);
    } else if (boundary === this.mode3EndDot) {
      this.finishMode3();
    } else {
      this.dotInLine = 0;
      this.mode3EndDot = TRANSFER_END_DOT;
      const nextLine = (this.registers.ly + 1) % TOTAL_LINES;
      this.registers.setScanline(nextLine);

      if (nextLine === VISIBLE_LINES) {
        this.frameCount += 1;
        this.registers.setMode(1);
        this.interrupts.request(InterruptSource.VBlank);
      } else if (nextLine < VISIBLE_LINES) {
        this.registers.setMode(2);
      } else {
        this.registers.setMode(1);
      }
    }

    this.updateStatInterruptLine();
  }

  private finishMode3(): void {
    const line = this.registers.ly;
    if (line < VISIBLE_LINES && this.renderer) {
      this.renderer.finishScanline();
      if (this.isWindowVisibleOnLine(line)) this.windowLine += 1;
    }
    this.mode3EndDot = TRANSFER_END_DOT;
    this.mode3SpritePenalty = 0;
    this.registers.setMode(0);
    this.updateStatInterruptLine();
  }

  private isWindowVisibleOnLine(line: number): boolean {
    const lcdc = this.registers.read8(0xff40);
    const wy = this.registers.read8(0xff4a);
    const wx = this.registers.read8(0xff4b);
    return (lcdc & 0x21) === 0x21 && line >= wy && wx <= 166;
  }

  /**
   * STAT is a single wired-OR interrupt signal. Request LCD STAT only on its
   * low-to-high edge, not once for every enabled source independently.
   */
  private updateStatInterruptLine(): void {
    if (!this.lcdWasEnabled) {
      this.statInterruptLine = false;
      return;
    }

    const stat = this.registers.read8(0xff41);
    const mode = stat & 0x03;
    const coincidence = (stat & 0x04) !== 0;
    const signal =
      ((mode === 0) && (stat & 0x08) !== 0) ||
      ((mode === 1) && (stat & 0x10) !== 0) ||
      ((mode === 2) && (stat & 0x20) !== 0) ||
      (coincidence && (stat & 0x40) !== 0);

    if (signal && !this.statInterruptLine) {
      this.interrupts.request(InterruptSource.LcdStat);
    }
    this.statInterruptLine = signal;
  }
}
