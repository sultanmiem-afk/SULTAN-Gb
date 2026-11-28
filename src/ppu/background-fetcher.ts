import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "./registers";
import { DmgPixelFifo } from "./pixel-fifo";

type FetchStage = "tile" | "low" | "high" | "sleep" | "push";

const TILE_MAP_0 = 0x9800;
const TILE_MAP_1 = 0x9c00;
const TILE_DATA_UNSIGNED = 0x8000;
const TILE_DATA_SIGNED = 0x9000;

/**
 * Dot-stepped DMG background tile fetcher.
 *
 * Each memory-fetch stage occupies two PPU dots. The push stage waits until
 * the FIFO has room for a complete tile row. Sprite/window fetch penalties
 * and the pixel-output clock are intentionally owned by the higher pipeline.
 */
export class DmgBackgroundFetcher {
  private stage: FetchStage = "tile";
  private stageDots = 0;
  private tileX = 0;
  private tileNumber = 0;
  private lowByte = 0;
  private highByte = 0;
  private windowMode = false;
  private windowLine = 0;
  private scanline = 0;

  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly vram: MemoryMappedDevice,
    private readonly fifo: DmgPixelFifo,
  ) {
    this.reset();
  }

  get currentStage(): FetchStage {
    return this.stage;
  }

  get fetchedTileX(): number {
    return this.tileX;
  }

  /** Start/restart fetching at the tile containing the supplied pixel X. */
  reset(
    pixelX = this.registers.read8(R.SCX) & 0xff,
    window = false,
    windowLine = this.registers.read8(R.LY),
    scanline = this.registers.read8(R.LY),
  ): void {
    if (!Number.isInteger(pixelX) || pixelX < 0 || pixelX > 255) {
      throw new RangeError(`Invalid fetch X coordinate: ${pixelX}.`);
    }
    this.tileX = pixelX >>> 3;
    if (!Number.isInteger(windowLine) || windowLine < 0 || windowLine > 255) {
      throw new RangeError(`Invalid window line coordinate: ${windowLine}.`);
    }
    if (!Number.isInteger(scanline) || scanline < 0 || scanline > 153) {
      throw new RangeError(`Invalid scanline coordinate: ${scanline}.`);
    }
    this.windowMode = window;
    this.windowLine = windowLine;
    this.scanline = scanline;
    this.stage = "tile";
    this.stageDots = 0;
    this.tileNumber = 0;
    this.lowByte = 0;
    this.highByte = 0;
  }

  /** Advance exactly one PPU dot. Returns true when an 8-pixel row is pushed. */
  stepDot(): boolean {
    if (this.stage === "push") {
      if (this.fifo.size > 8) return false;
      this.fifo.pushTileRow(this.lowByte, this.highByte);
      this.tileX = (this.tileX + 1) & 31;
      this.stage = "tile";
      this.stageDots = 0;
      return true;
    }

    this.stageDots += 1;
    if (this.stageDots < 2) return false;
    this.stageDots = 0;

    switch (this.stage) {
      case "tile":
        this.fetchTileNumber();
        this.stage = "low";
        break;
      case "low":
        this.fetchTileByte(false);
        this.stage = "high";
        break;
      case "high":
        this.fetchTileByte(true);
        this.stage = "sleep";
        break;
      case "sleep":
        this.stage = "push";
        break;
    }
    return false;
  }

  private fetchTileNumber(): void {
    const lcdc = this.registers.read8(R.LCDC);
    const line = this.windowMode
      ? this.windowLine
      : (this.scanline + this.registers.read8(R.SCY)) & 0xff;
    const mapBase = this.windowMode
      ? ((lcdc & 0x40) !== 0 ? TILE_MAP_1 : TILE_MAP_0)
      : ((lcdc & 0x08) !== 0 ? TILE_MAP_1 : TILE_MAP_0);
    const mapRow = (line >>> 3) & 31;
    this.tileNumber = this.vram.read8(mapBase + mapRow * 32 + this.tileX);
  }

  private fetchTileByte(highPlane: boolean): void {
    const lcdc = this.registers.read8(R.LCDC);
    const line = this.windowMode
      ? this.windowLine
      : (this.scanline + this.registers.read8(R.SCY)) & 0xff;
    const row = line & 7;
    const tileAddress = (lcdc & 0x10) !== 0
      ? TILE_DATA_UNSIGNED + this.tileNumber * 16
      : TILE_DATA_SIGNED + (this.tileNumber < 0x80 ? this.tileNumber : this.tileNumber - 0x100) * 16;
    const address = tileAddress + row * 2 + (highPlane ? 1 : 0);
    if (highPlane) this.highByte = this.vram.read8(address);
    else this.lowByte = this.vram.read8(address);
  }
}
