import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "./registers";
import { DmgPixelFifo } from "./pixel-fifo";
import { DmgBackgroundFetcher } from "./background-fetcher";

export const DMG_VISIBLE_WIDTH = 160;

export interface DmgBackgroundLineResult {
  readonly colorIds: Uint8Array;
  readonly dots: number;
}
export interface DmgBackgroundPixel {
  readonly x: number;
  readonly colorId: number;
}

/** Stateful dot-stepped DMG background/window fetch and pixel-output pipeline. */
export class DmgBackgroundPixelPipeline {
  private readonly fifo = new DmgPixelFifo();
  private readonly fetcher: DmgBackgroundFetcher;
  private output = new Uint8Array(DMG_VISIBLE_WIDTH);
  private active = false;
  private bgEnabled = false;
  private line = 0;
  private windowLine = 0;
  private windowEnabled = false;
  private windowStarted = false;
  private windowStart = 0;
  private windowOrigin = 0;
  private discard = 0;
  private screenX = 0;
  private dotCount = 0;
  private startupDelay = 0;
  private windowRestartDelay = 0;

  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly vram: MemoryMappedDevice,
  ) {
    this.fetcher = new DmgBackgroundFetcher(this.registers, this.vram, this.fifo);
  }

  get complete(): boolean { return !this.active; }
  /** True only after the window fetcher has actually restarted on this line. */
  get didStartWindow(): boolean { return this.windowStarted; }
  get dots(): number { return this.dotCount; }
  get emittedPixels(): number { return this.screenX; }
  get spriteFetchReady(): boolean { return this.bgEnabled ? this.dotCount >= 11 : this.dotCount >= 12; }
  get colorIds(): Uint8Array { return this.output.slice(); }

  beginLine(line: number, windowLine = line): void {
    if (!Number.isInteger(line) || line < 0 || line > 143) {
      throw new RangeError(`Invalid visible scanline: ${line}.`);
    }
    if (!Number.isInteger(windowLine) || windowLine < 0 || windowLine > 255) {
      throw new RangeError(`Invalid window line: ${windowLine}.`);
    }

    this.line = line;
    this.windowLine = windowLine;
    this.output = new Uint8Array(DMG_VISIBLE_WIDTH);
    this.fifo.clear();
    this.screenX = 0;
    this.dotCount = 0;
    this.windowRestartDelay = 0;
    this.windowStarted = false;
    const lcdc = this.registers.read8(R.LCDC);
    this.bgEnabled = (lcdc & 0x01) !== 0;
    this.startupDelay = this.bgEnabled ? 6 : 12;
    this.windowOrigin = this.registers.read8(R.WX) - 7;
    this.windowStart = Math.max(0, this.windowOrigin);
    this.windowEnabled = this.bgEnabled && (lcdc & 0x20) !== 0 &&
      line >= this.registers.read8(R.WY) && this.registers.read8(R.WX) <= 166;
    this.discard = this.registers.read8(R.SCX) & 7;
    this.fetcher.reset(this.registers.read8(R.SCX), false, windowLine, line);
    this.active = true;
  }

  /** Advance one PPU dot and return a pixel only when the output stage emits it. */
  stepDot(): DmgBackgroundPixel | undefined {
    const packed = this.stepDotPacked();
    return packed < 0 ? undefined : { x: packed >>> 2, colorId: packed & 3 };
  }

  /**
   * Allocation-free output for the real-time renderer.
   * Returns -1 when no pixel is emitted, otherwise (screenX << 2) | colorId.
   */
  stepDotPacked(): number {
    if (!this.active) return -1;
    this.dotCount += 1;

    if (!this.bgEnabled) {
      if (this.startupDelay > 0) {
        this.startupDelay -= 1;
        return -1;
      }
      const x = this.screenX;
      this.output[x] = 0;
      this.screenX += 1;
      if (this.screenX === DMG_VISIBLE_WIDTH) this.active = false;
      return x << 2;
    }

    if (this.windowEnabled && !this.windowStarted && this.screenX >= this.windowStart) {
      const windowSourceX = this.screenX - this.windowOrigin;
      this.fifo.clear();
      this.fetcher.reset(windowSourceX, true, this.windowLine, this.line);
      this.discard = windowSourceX & 7;
      this.windowRestartDelay = 6;
      this.windowStarted = true;
    }

    if (this.startupDelay > 0) {
      this.startupDelay -= 1;
      return undefined;
    }
    if (this.windowRestartDelay > 0) {
      this.windowRestartDelay -= 1;
      return undefined;
    }

    this.fetcher.stepDot();
    const colorId = this.fifo.pop();
    if (colorId === undefined) return undefined;
    if (this.discard > 0) {
      this.discard -= 1;
      return undefined;
    }

    const x = this.screenX;
    this.output[x] = colorId;
    this.screenX += 1;
    if (this.screenX === DMG_VISIBLE_WIDTH) this.active = false;
    return (x << 2) | colorId;
  }

  /** Hold BG fetch/output for one sprite-fetch stall dot. */
  stallDot(): void {
    if (this.active) this.dotCount += 1;
  }

  /** Convenience runner for tests and offline line rendering. */
  renderLine(line: number, windowLine = line): DmgBackgroundLineResult {
    this.beginLine(line, windowLine);
    let guard = 0;
    while (!this.complete && guard < 4096) {
      this.stepDot();
      guard += 1;
    }
    if (!this.complete) {
      throw new Error(`Background pipeline stalled after ${guard} dots at X=${this.screenX}.`);
    }
    return {
      colorIds: this.output.slice(),
      dots: this.bgEnabled ? this.dotCount : 0,
    };
  }
}
