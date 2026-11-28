import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "./registers";
import { DmgPixelFifo } from "./pixel-fifo";
import { DmgBackgroundFetcher } from "./background-fetcher";

export const DMG_VISIBLE_WIDTH = 160;

export interface DmgBackgroundLineResult {
  readonly colorIds: Uint8Array;
  readonly dots: number;
}

/**
 * Runs the DMG background/window fetcher and FIFO until one visible line has
 * been emitted. The returned dot count is the fetch/output work consumed by
 * this background-only pipeline; sprite stalls are not included.
 */
export class DmgBackgroundPixelPipeline {
  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly vram: MemoryMappedDevice,
  ) {}

  renderLine(line: number, windowLine = line): DmgBackgroundLineResult {
    if (!Number.isInteger(line) || line < 0 || line > 143) {
      throw new RangeError(`Invalid visible scanline: ${line}.`);
    }
    if (!Number.isInteger(windowLine) || windowLine < 0 || windowLine > 255) {
      throw new RangeError(`Invalid window line: ${windowLine}.`);
    }

    const output = new Uint8Array(DMG_VISIBLE_WIDTH);
    const lcdc = this.registers.read8(R.LCDC);
    if ((lcdc & 0x01) === 0) return { colorIds: output, dots: 0 };

    const fifo = new DmgPixelFifo();
    const fetcher = new DmgBackgroundFetcher(this.registers, this.vram, fifo);
    const scx = this.registers.read8(R.SCX);
    const wx = this.registers.read8(R.WX) - 7;
    const wy = this.registers.read8(R.WY);
    const windowEnabled = (lcdc & 0x20) !== 0 && line >= wy && this.registers.read8(R.WX) <= 166;
    const windowStart = Math.max(0, wx);
    let windowStarted = false;
    let discard = scx & 7;
    let screenX = 0;
    let dots = 0;

    fetcher.reset(scx, false, windowLine, line);

    while (screenX < DMG_VISIBLE_WIDTH && dots < 4096) {
      if (windowEnabled && !windowStarted && screenX >= windowStart) {
        const windowSourceX = screenX - wx;
        fifo.clear();
        fetcher.reset(windowSourceX, true, windowLine, line);
        discard = windowSourceX & 7;
        windowStarted = true;
      }

      fetcher.stepDot();
      dots += 1;

      const pixel = fifo.pop();
      if (pixel === undefined) continue;
      if (discard > 0) {
        discard -= 1;
        continue;
      }
      output[screenX] = pixel;
      screenX += 1;
    }

    if (screenX !== DMG_VISIBLE_WIDTH) {
      throw new Error(`Background pipeline stalled after ${dots} dots at X=${screenX}.`);
    }
    return { colorIds: output, dots };
  }
}
