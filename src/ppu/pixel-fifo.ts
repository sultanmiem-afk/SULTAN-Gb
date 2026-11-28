/**
 * DMG background/window pixel FIFO.
 *
 * Stores raw two-bit color IDs in screen order. Palette mapping is deliberately
 * left to the pixel output stage so BGP changes can be observed at output time.
 */
export class DmgPixelFifo {
  private pixels: number[] = [];
  private head = 0;

  get size(): number {
    return this.pixels.length - this.head;
  }

  get empty(): boolean {
    return this.size === 0;
  }

  push(colorId: number): void {
    if (!Number.isInteger(colorId) || colorId < 0 || colorId > 3) {
      throw new RangeError(`Invalid DMG pixel color ID: ${colorId}. Expected 0-3.`);
    }
    this.compactIfNeeded();
    this.pixels.push(colorId);
  }

  /** Append one decoded 8-pixel tile row, leftmost pixel first. */
  pushTileRow(lowByte: number, highByte: number): void {
    this.assertByte(lowByte, "low tile byte");
    this.assertByte(highByte, "high tile byte");
    // Tile fetch is the hot path: validate the two source bytes once and
    // append decoded pixels directly instead of re-entering push() eight times.
    this.compactIfNeeded();
    for (let bit = 7; bit >= 0; bit -= 1) {
      this.pixels.push((((highByte >>> bit) & 1) << 1) | ((lowByte >>> bit) & 1));
    }
  }

  /** Remove and return the next pixel, or undefined when empty. */
  pop(): number | undefined {
    if (this.empty) return undefined;
    const pixel = this.pixels[this.head];
    this.head += 1;
    if (this.head === this.pixels.length) this.clear();
    else this.compactIfNeeded();
    return pixel;
  }

  /** Discard up to count pixels from the front; returns the number discarded. */
  discard(count: number): number {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError(`Invalid FIFO discard count: ${count}.`);
    }
    const discarded = Math.min(count, this.size);
    this.head += discarded;
    if (this.empty) this.clear();
    else this.compactIfNeeded();
    return discarded;
  }

  clear(): void {
    this.pixels = [];
    this.head = 0;
  }

  private compactIfNeeded(): void {
    if (this.head >= 16 && this.head * 2 >= this.pixels.length) {
      this.pixels = this.pixels.slice(this.head);
      this.head = 0;
    }
  }

  private assertByte(value: number, label: string): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(`Invalid ${label}: ${value}. Expected 0-255.`);
    }
  }
}
