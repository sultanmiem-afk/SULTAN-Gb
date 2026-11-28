import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "./registers";

export const DMG_SCREEN_WIDTH = 160;
export const DMG_SCREEN_HEIGHT = 144;
const TILE_MAP_0 = 0x9800;
const TILE_MAP_1 = 0x9c00;
const TILE_DATA_UNSIGNED = 0x8000;
const TILE_DATA_SIGNED = 0x9000;
const OAM_START = 0xfe00;
const MAX_SPRITES_PER_LINE = 10;

interface SelectedSprite {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly tile: number;
  readonly flags: number;
}

/**
 * DMG tile/sprite scanline renderer.
 *
 * This is a rendering stage, not a timing model: it produces the final pixel
 * values for a requested scanline. FIFO fetch timing, sprite stalls and
 * variable Mode-3 duration are intentionally handled by the PPU pipeline.
 */
export class DmgPpuScanlineRenderer {
  readonly framebuffer = new Uint8Array(DMG_SCREEN_WIDTH * DMG_SCREEN_HEIGHT);
  /** Raw two-bit BG/window color IDs, before BGP palette mapping. */
  readonly backgroundColorIds = new Uint8Array(DMG_SCREEN_WIDTH);

  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly vram: MemoryMappedDevice,
    private readonly oam: MemoryMappedDevice,
  ) {}

  clear(shade = 0): void {
    this.framebuffer.fill(shade & 0x03);
    this.backgroundColorIds.fill(0);
  }

  /**
   * Render one visible scanline. windowLine is the internal window row
   * counter; callers increment it only on lines where the window is visible.
   */
  renderScanline(line: number, windowLine = Math.max(0, line - this.registers.read8(R.WY))): void {
    if (!Number.isInteger(line) || line < 0 || line >= DMG_SCREEN_HEIGHT) {
      throw new RangeError(`Invalid visible scanline: ${line}. Expected 0-143.`);
    }
    if (!Number.isInteger(windowLine) || windowLine < 0) {
      throw new RangeError(`Invalid window line: ${windowLine}.`);
    }

    const lcdc = this.registers.read8(R.LCDC);
    const lineOffset = line * DMG_SCREEN_WIDTH;
    const bgEnabled = (lcdc & 0x01) !== 0;
    const windowEnabled = bgEnabled && (lcdc & 0x20) !== 0;
    const bgMap = (lcdc & 0x08) !== 0 ? TILE_MAP_1 : TILE_MAP_0;
    const windowMap = (lcdc & 0x40) !== 0 ? TILE_MAP_1 : TILE_MAP_0;
    const scx = this.registers.read8(R.SCX);
    const scy = this.registers.read8(R.SCY);
    const wy = this.registers.read8(R.WY);
    const wx = this.registers.read8(R.WX) - 7;
    const bgp = this.registers.read8(R.BGP);

    for (let x = 0; x < DMG_SCREEN_WIDTH; x += 1) {
      let colorId = 0;
      if (bgEnabled) {
        colorId = this.tilePixel(bgMap, (x + scx) & 0xff, (line + scy) & 0xff, lcdc);
        if (windowEnabled && line >= wy && x >= wx) {
          colorId = this.tilePixel(windowMap, x - wx, windowLine, lcdc);
        }
      }
      this.backgroundColorIds[x] = colorId;
      this.framebuffer[lineOffset + x] = this.mapShade(bgp, colorId);
    }

    if ((lcdc & 0x02) === 0) return;
    this.renderSprites(line, lineOffset, lcdc);
  }

  private tilePixel(mapBase: number, pixelX: number, pixelY: number, lcdc: number): number {
    const mapAddress = mapBase + (((pixelY >>> 3) & 31) * 32) + ((pixelX >>> 3) & 31);
    const tileNumber = this.vram.read8(mapAddress);
    const unsignedMode = (lcdc & 0x10) !== 0;
    const tileAddress = unsignedMode
      ? TILE_DATA_UNSIGNED + tileNumber * 16
      : TILE_DATA_SIGNED + (tileNumber < 0x80 ? tileNumber : tileNumber - 0x100) * 16;
    const rowAddress = tileAddress + ((pixelY & 7) * 2);
    const bit = 7 - (pixelX & 7);
    const low = (this.vram.read8(rowAddress) >>> bit) & 1;
    const high = (this.vram.read8(rowAddress + 1) >>> bit) & 1;
    return (high << 1) | low;
  }

  private renderSprites(line: number, lineOffset: number, lcdc: number): void {
    const spriteHeight = (lcdc & 0x04) !== 0 ? 16 : 8;
    const selected: SelectedSprite[] = [];

    // Hardware selects the first ten OAM entries matching Y, even if X is off-screen.
    for (let index = 0; index < 40 && selected.length < MAX_SPRITES_PER_LINE; index += 1) {
      const base = OAM_START + index * 4;
      const spriteY = this.oam.read8(base) - 16;
      if (line < spriteY || line >= spriteY + spriteHeight) continue;
      selected.push({
        index,
        x: this.oam.read8(base + 1) - 8,
        y: spriteY,
        tile: this.oam.read8(base + 2),
        flags: this.oam.read8(base + 3),
      });
    }

    // DMG priority: lower X first, then lower OAM index for equal X.
    selected.sort((a, b) => a.x - b.x || a.index - b.index);
    const claimed = new Uint8Array(DMG_SCREEN_WIDTH);

    for (const sprite of selected) {
      let row = line - sprite.y;
      if ((sprite.flags & 0x40) !== 0) row = spriteHeight - 1 - row;

      let tile = sprite.tile;
      if (spriteHeight === 16) {
        tile &= 0xfe;
        tile += row >>> 3;
        row &= 7;
      }

      const tileAddress = 0x8000 + tile * 16 + row * 2;
      const low = this.vram.read8(tileAddress);
      const high = this.vram.read8(tileAddress + 1);
      const palette = this.registers.read8((sprite.flags & 0x10) !== 0 ? R.OBP1 : R.OBP0);

      for (let pixel = 0; pixel < 8; pixel += 1) {
        const screenX = sprite.x + pixel;
        if (screenX < 0 || screenX >= DMG_SCREEN_WIDTH || claimed[screenX] !== 0) continue;

        const bit = (sprite.flags & 0x20) !== 0 ? pixel : 7 - pixel;
        const colorId = (((high >>> bit) & 1) << 1) | ((low >>> bit) & 1);
        if (colorId === 0) continue;

        // The highest-priority opaque sprite claims the pixel even when hidden by BG.
        claimed[screenX] = 1;
        if ((sprite.flags & 0x80) !== 0 && this.backgroundColorIds[screenX] !== 0) continue;
        this.framebuffer[lineOffset + screenX] = this.mapShade(palette, colorId);
      }
    }
  }

  private mapShade(palette: number, colorId: number): number {
    return (palette >>> (colorId * 2)) & 0x03;
  }
}
