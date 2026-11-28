import type { MemoryMappedDevice } from "./memory-device";
import { InterruptSource, type DmgInterruptFlags } from "./interrupt-flags";

export const DIV_ADDRESS = 0xff04;
export const TIMA_ADDRESS = 0xff05;
export const TMA_ADDRESS = 0xff06;
export const TAC_ADDRESS = 0xff07;

const TAC_ENABLE = 0x04;
const TAC_CLOCK_SELECT = 0x03;
const DIVIDER_MASK = 0xffff;
const RELOAD_DELAY_T_CYCLES = 4;

type InterruptRequester = Pick<DmgInterruptFlags, "request">;

/**
 * DMG programmable divider/timer.
 *
 * tick() advances the hardware by T-cycles (not machine cycles). TIMA is
 * clocked by falling edges of a selected divider-counter bit. Overflow
 * reloads TMA after four T-cycles and requests the timer interrupt.
 */
export class DmgTimer implements MemoryMappedDevice {
  private dividerCounter = 0;
  private timerCounter = 0;
  private timerModulo = 0;
  private timerControl = 0;
  private reloadDelay: number | null = null;
  private readonly apuFrameSequencerListeners = new Set<() => void>();

  constructor(
    private readonly interrupts: InterruptRequester,
    onApuFrameSequencerClock: () => void = () => {},
  ) {
    this.apuFrameSequencerListeners.add(onApuFrameSequencerClock);
  }

  /** Subscribe an APU frame sequencer to DIV-APU falling edges. */
  addApuFrameSequencerListener(listener: () => void): () => void {
    this.apuFrameSequencerListeners.add(listener);
    return () => this.apuFrameSequencerListeners.delete(listener);
  }

  read8(address: number): number {
    switch (address) {
      case DIV_ADDRESS:
        return (this.dividerCounter >>> 8) & 0xff;
      case TIMA_ADDRESS:
        return this.timerCounter;
      case TMA_ADDRESS:
        return this.timerModulo;
      case TAC_ADDRESS:
        return 0xf8 | this.timerControl;
      default:
        throw new RangeError(`Invalid timer register address: 0x${address.toString(16)}.`);
    }
  }

  write8(address: number, value: number): void {
    this.assertByte(value);

    switch (address) {
      case DIV_ADDRESS: {
        const oldSignal = this.timerSignal();
        const oldApuSignal = this.apuDividerSignal();
        this.dividerCounter = 0;
        this.applyFallingEdge(oldSignal);
        this.applyApuFallingEdge(oldApuSignal);
        return;
      }
      case TIMA_ADDRESS:
        // A TIMA write during the overflow delay cancels the pending reload.
        this.timerCounter = value;
        this.reloadDelay = null;
        return;
      case TMA_ADDRESS:
        this.timerModulo = value;
        return;
      case TAC_ADDRESS: {
        const oldSignal = this.timerSignal();
        this.timerControl = value & 0x07;
        this.applyFallingEdge(oldSignal);
        return;
      }
      default:
        throw new RangeError(`Invalid timer register address: 0x${address.toString(16)}.`);
    }
  }

  /** Advance the timer by an integer number of T-cycles. */
  tick(tCycles: number): void {
    if (!Number.isInteger(tCycles) || tCycles < 0) {
      throw new RangeError(`Invalid T-cycle count: ${tCycles}. Expected a non-negative integer.`);
    }

    for (let cycle = 0; cycle < tCycles; cycle += 1) {
      if (this.reloadDelay !== null) {
        this.reloadDelay -= 1;
        if (this.reloadDelay === 0) {
          this.timerCounter = this.timerModulo;
          this.reloadDelay = null;
          this.interrupts.request(InterruptSource.Timer);
        }
      }

      const oldSignal = this.timerSignal();
      const oldApuSignal = this.apuDividerSignal();
      this.dividerCounter = (this.dividerCounter + 1) & DIVIDER_MASK;
      this.applyFallingEdge(oldSignal);
      this.applyApuFallingEdge(oldApuSignal);
    }
  }

  /** DIV-APU is divider-counter bit 12, observed on its falling edge. */
  private apuDividerSignal(): boolean {
    return ((this.dividerCounter >>> 12) & 1) !== 0;
  }

  private applyApuFallingEdge(oldSignal: boolean): void {
    if (oldSignal && !this.apuDividerSignal()) {
      for (const listener of this.apuFrameSequencerListeners) listener();
    }
  }

  private timerSignal(): boolean {
    if ((this.timerControl & TAC_ENABLE) === 0) {
      return false;
    }

    const selectedBit = [9, 3, 5, 7][this.timerControl & TAC_CLOCK_SELECT];
    return ((this.dividerCounter >>> selectedBit) & 1) !== 0;
  }

  private applyFallingEdge(oldSignal: boolean): void {
    if (oldSignal && !this.timerSignal()) {
      this.incrementTima();
    }
  }

  private incrementTima(): void {
    // While a reload is pending, further divider edges do not increment TIMA.
    if (this.reloadDelay !== null) {
      return;
    }

    if (this.timerCounter === 0xff) {
      this.timerCounter = 0;
      this.reloadDelay = RELOAD_DELAY_T_CYCLES;
      return;
    }

    this.timerCounter = (this.timerCounter + 1) & 0xff;
  }

  private assertByte(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError(`Invalid timer byte: ${value}. Expected 0x00-0xFF.`);
    }
  }
}
