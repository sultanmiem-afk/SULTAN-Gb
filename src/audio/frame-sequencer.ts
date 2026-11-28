/**
 * Shared DMG APU frame sequencer.
 *
 * It is clocked by falling edges of divider-counter bit 12 (DIV-APU),
 * not by an independent wall-clock timer. Each edge advances one of the
 * eight sequencer steps.
 */

export interface ApuLengthClock {
  clockLength(): void;
}

export interface ApuEnvelopeClock {
  clockEnvelope(): void;
}

export interface ApuSweepClock {
  clockSweep(): void;
}

export interface ApuFrameSequencerChannels {
  readonly pulse1: ApuLengthClock & ApuEnvelopeClock & ApuSweepClock;
  readonly pulse2: ApuLengthClock & ApuEnvelopeClock;
  readonly wave: ApuLengthClock;
  readonly noise: ApuLengthClock & ApuEnvelopeClock;
}

export class DmgApuFrameSequencer {
  private step = 0;

  constructor(private readonly channels: ApuFrameSequencerChannels) {}

  /** Execute the current step and advance to the next step. */
  clock(): void {
    switch (this.step) {
      case 0:
      case 4:
        this.clockLength();
        break;
      case 2:
      case 6:
        this.clockLength();
        this.channels.pulse1.clockSweep();
        break;
      case 7:
        this.channels.pulse1.clockEnvelope();
        this.channels.pulse2.clockEnvelope();
        this.channels.noise.clockEnvelope();
        break;
      case 1:
      case 3:
      case 5:
        break;
      default: {
        const unreachable: never = this.step;
        throw new Error(`Invalid APU frame-sequencer step: ${unreachable}`);
      }
    }

    this.step = (this.step + 1) & 0x07;
  }

  /** Returns the step that will be executed by the next clock(). */
  getStep(): number {
    return this.step;
  }

  private clockLength(): void {
    this.channels.pulse1.clockLength();
    this.channels.pulse2.clockLength();
    this.channels.wave.clockLength();
    this.channels.noise.clockLength();
  }
}
