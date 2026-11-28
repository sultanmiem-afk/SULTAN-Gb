import type { MemoryMappedDevice } from "../memory/memory-device";
import { DmgPpuRegisters, PPU_REGISTER_ADDRESSES as R } from "./registers";
import { DmgBackgroundPixelPipeline } from "./background-pipeline";

export const DMG_SCREEN_WIDTH = 160;
export const DMG_SCREEN_HEIGHT = 144;
const OAM_START = 0xfe00;
const MAX_SPRITES_PER_LINE = 10;

interface SelectedSprite {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly tile: number;
  readonly flags: number;
}
interface PreparedSpritePixelRow {
  readonly x: number;
  readonly flags: number;
  readonly low: number;
  readonly high: number;
  readonly palette: number;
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
  private preparedBackground?: { line: number; windowLine: number; colorIds: Uint8Array; dots: number };
  private activePipeline?: DmgBackgroundPixelPipeline;
  private activeLine = -1;
  private activeSprites: PreparedSpritePixelRow[] = [];
  private readonly spriteShadeByX = new Int8Array(DMG_SCREEN_WIDTH);
  private readonly spriteBehindByX = new Uint8Array(DMG_SCREEN_WIDTH);
  private spriteStalls: Array<{ x: number; dots: number }> = [];
  private nextSpriteStall = 0;
  private spriteStallRemaining = 0;

  constructor(
    private readonly registers: DmgPpuRegisters,
    private readonly vram: MemoryMappedDevice,
    private readonly oam: MemoryMappedDevice,
  ) {}

  clear(shade = 0): void {
    this.framebuffer.fill(shade & 0x03);
    this.backgroundColorIds.fill(0);
  }

  /** Begin a real dot-stepped BG/window transfer for the PPU Mode-3 phase. */
  beginScanline(line: number, windowLine: number): void {
    this.assertScanline(line, windowLine);
    const pipeline = new DmgBackgroundPixelPipeline(this.registers, this.vram);
    pipeline.beginLine(line, windowLine);
    this.activePipeline = pipeline;
    this.activeLine = line;
    this.activeSprites = this.prepareSpritePixels(line, this.registers.read8(R.LCDC));
    this.prepareSpriteLinePixels();
    const scx = this.registers.read8(R.SCX);
    this.spriteStalls = this.activeSprites
      .filter(sprite => sprite.x >= -7 && sprite.x < DMG_SCREEN_WIDTH)
      .map(sprite => ({ x: Math.max(0, sprite.x), dots: 11 - Math.min(5, (sprite.x + scx) & 7) }));
    this.nextSpriteStall = 0;
    this.spriteStallRemaining = 0;
    this.preparedBackground = undefined;
  }

  /** Advance one PPU dot; pixels enter the framebuffer as the FIFO emits them. */
  stepScanlineDot(): boolean {
    if (!this.activePipeline) return true;
    if (this.spriteStallRemaining > 0) {
      this.activePipeline.stallDot();
      this.spriteStallRemaining -= 1;
      return this.activePipeline.complete;
    }
    const nextStall = this.spriteStalls[this.nextSpriteStall];
    if (nextStall && this.activePipeline.spriteFetchReady &&
      this.activePipeline.emittedPixels >= nextStall.x) {
      this.nextSpriteStall += 1;
      this.spriteStallRemaining = nextStall.dots - 1;
      this.activePipeline.stallDot();
      return this.activePipeline.complete;
    }
    const packedPixel = this.activePipeline.stepDotPacked();
    if (packedPixel >= 0) {
      const x = packedPixel >>> 2;
      const colorId = packedPixel & 3;
      const offset = this.activeLine * DMG_SCREEN_WIDTH + x;
      this.backgroundColorIds[x] = colorId;
      let shade = this.mapShade(this.registers.read8(R.BGP), colorId);
      const spriteShade = this.spriteShadeAt(x, colorId);
      if (spriteShade !== undefined) shade = spriteShade;
      this.framebuffer[offset] = shade;
    }
    return this.activePipeline.complete;
  }

  /** Finish sprite composition after BG/window pixel output and Mode-3 stalls. */
  finishScanline(): boolean {
    if (!this.activePipeline) return false;
    if (!this.activePipeline.complete) throw new Error("Cannot finish a scanline before its pixel pipeline completes.");
    const windowWasUsed = this.activePipeline.didStartWindow;
    this.activePipeline = undefined;
    this.activeLine = -1;
    this.activeSprites = [];
    this.spriteStalls = [];
    this.nextSpriteStall = 0;
    this.spriteStallRemaining = 0;
    return windowWasUsed;
  }

  abortScanline(): void {
    this.activePipeline = undefined;
    this.activeLine = -1;
    this.activeSprites = [];
    this.spriteStalls = [];
    this.nextSpriteStall = 0;
    this.spriteStallRemaining = 0;
    this.preparedBackground = undefined;
  }

  /** Run the BG/window fetch pipeline to determine this line's Mode 3 work. */
  measureScanline(line: number, windowLine = Math.max(0, line - this.registers.read8(R.WY))): number {
    this.assertScanline(line, windowLine);
    const result = new DmgBackgroundPixelPipeline(this.registers, this.vram).renderLine(line, windowLine);
    this.preparedBackground = { line, windowLine, colorIds: result.colorIds, dots: result.dots };
    return result.dots;
  }

  /** Estimate DMG Mode-3 sprite fetch stalls for the selected OAM entries. */
  measureSpriteFetchPenalty(line: number): number {
    this.assertScanline(line, 0);
    const lcdc = this.registers.read8(R.LCDC);
    if ((lcdc & 0x02) === 0) return 0;
    const height = (lcdc & 0x04) !== 0 ? 16 : 8;
    const scx = this.registers.read8(R.SCX);
    let selected = 0;
    let penalty = 0;
    for (let index = 0; index < 40 && selected < MAX_SPRITES_PER_LINE; index += 1) {
      const base = OAM_START + index * 4;
      const spriteY = this.oam.read8(base) - 16;
      if (line < spriteY || line >= spriteY + height) continue;
      selected += 1;
      const rawX = this.oam.read8(base + 1);
      if (rawX === 0 || rawX >= 168) continue;
      const phase = (rawX - 8 + scx) & 7;
      penalty += 11 - Math.min(5, phase);
    }
    return penalty;
  }

  /**
   * Render one visible scanline. windowLine is the internal window row
   * counter; callers increment it only on lines where the window is visible.
   */
  renderScanline(line: number, windowLine = Math.max(0, line - this.registers.read8(R.WY))): number {
    this.assertScanline(line, windowLine);

    const lcdc = this.registers.read8(R.LCDC);
    const lineOffset = line * DMG_SCREEN_WIDTH;
    const bgp = this.registers.read8(R.BGP);
    const prepared = this.preparedBackground;
    this.preparedBackground = undefined;
    const background = prepared?.line === line && prepared.windowLine === windowLine
      ? { colorIds: prepared.colorIds, dots: prepared.dots }
      : new DmgBackgroundPixelPipeline(this.registers, this.vram).renderLine(line, windowLine);

    for (let x = 0; x < DMG_SCREEN_WIDTH; x += 1) {
      const colorId = background.colorIds[x];
      this.backgroundColorIds[x] = colorId;
      this.framebuffer[lineOffset + x] = this.mapShade(bgp, colorId);
    }

    if ((lcdc & 0x02) !== 0) this.renderSprites(line, lineOffset, lcdc);
    return background.dots;
  }

  private assertScanline(line: number, windowLine: number): void {
    if (!Number.isInteger(line) || line < 0 || line >= DMG_SCREEN_HEIGHT) {
      throw new RangeError(`Invalid visible scanline: ${line}. Expected 0-143.`);
    }
    if (!Number.isInteger(windowLine) || windowLine < 0) {
      throw new RangeError(`Invalid window line: ${windowLine}.`);
    }
  }

  private prepareSpritePixels(line: number, lcdc: number): PreparedSpritePixelRow[] {
    if ((lcdc & 0x02) === 0) return [];
    const spriteHeight = (lcdc & 0x04) !== 0 ? 16 : 8;
    const selected: SelectedSprite[] = [];
    for (let index = 0; index < 40 && selected.length < MAX_SPRITES_PER_LINE; index += 1) {
      const base = OAM_START + index * 4;
      const y = this.oam.read8(base) - 16;
      if (line < y || line >= y + spriteHeight) continue;
      selected.push({
        index, x: this.oam.read8(base + 1) - 8, y,
        tile: this.oam.read8(base + 2), flags: this.oam.read8(base + 3),
      });
    }
    selected.sort((a, b) => a.x - b.x || a.index - b.index);
    return selected.map(sprite => {
      let row = line - sprite.y;
      if ((sprite.flags & 0x40) !== 0) row = spriteHeight - 1 - row;
      let tile = sprite.tile;
      if (spriteHeight === 16) {
        tile &= 0xfe;
        tile += row >>> 3;
        row &= 7;
      }
      const address = 0x8000 + tile * 16 + row * 2;
      return {
        x: sprite.x, flags: sprite.flags,
        low: this.vram.read8(address), high: this.vram.read8(address + 1),
        palette: this.registers.read8((sprite.flags & 0x10) !== 0 ? R.OBP1 : R.OBP0),
      };
    });
  }

  /** Precompute the winning opaque sprite pixel for each X once per scanline. */
  private prepareSpriteLinePixels(): void {
    this.spriteShadeByX.fill(-1);
    this.spriteBehindByX.fill(0);
    for (const sprite of this.activeSprites) {
      for (let pixel = 0; pixel < 8; pixel += 1) {
        const screenX = sprite.x + pixel;
        if (screenX < 0 || screenX >= DMG_SCREEN_WIDTH || this.spriteShadeByX[screenX] >= 0) continue;
        const bit = (sprite.flags & 0x20) !== 0 ? pixel : 7 - pixel;
        const colorId = (((sprite.high >>> bit) & 1) << 1) | ((sprite.low >>> bit) & 1);
        if (colorId === 0) continue;
        this.spriteShadeByX[screenX] = this.mapShade(sprite.palette, colorId);
        this.spriteBehindByX[screenX] = (sprite.flags & 0x80) !== 0 ? 1 : 0;
      }
    }
  }

  /** Return the precomputed highest-priority opaque sprite shade for one BG pixel. */
  private spriteShadeAt(x: number, backgroundColorId: number): number | undefined {
    const shade = this.spriteShadeByX[x];
    if (shade < 0) return undefined;
    // A hidden high-priority opaque sprite still blocks lower-priority sprites.
    if (this.spriteBehindByX[x] !== 0 && backgroundColorId !== 0) return undefined;
    return shade;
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
