import type { MemoryMappedDevice } from "../memory/memory-device";
import type { DmgTimer } from "../memory/timer";
import { DmgNoiseChannel, NR41_ADDRESS, NR42_ADDRESS, NR43_ADDRESS, NR44_ADDRESS } from "./noise-channel";
import { DmgPulse1, NR10_ADDRESS, NR11_ADDRESS, NR12_ADDRESS, NR13_ADDRESS, NR14_ADDRESS } from "./pulse1";
import { DmgPulse2, NR21_ADDRESS, NR22_ADDRESS, NR23_ADDRESS, NR24_ADDRESS } from "./pulse2";
import { DmgWaveChannel, NR30_ADDRESS, NR31_ADDRESS, NR32_ADDRESS, NR33_ADDRESS, NR34_ADDRESS, WAVE_RAM_END, WAVE_RAM_START } from "./wave-channel";
import { DmgApuFrameSequencer } from "./frame-sequencer";

type DividerFrameSequencerSource = Pick<DmgTimer, "addApuFrameSequencerListener">;

/**
 * Digital DMG APU core: owns the four channel generators and frame sequencer.
 *
 * The system timer supplies DIV-APU falling edges; the main clock supplies
 * T-cycles through tick(). Global NR50/NR51/NR52 mixing and power control are
 * intentionally not implemented in this channel-core stage.
 */
export class DmgApu implements MemoryMappedDevice {
  readonly pulse1 = new DmgPulse1();
  readonly pulse2 = new DmgPulse2();
  readonly wave = new DmgWaveChannel();
  readonly noise = new DmgNoiseChannel();

  private readonly frameSequencer: DmgApuFrameSequencer;
  private readonly unsubscribeFrameClock: () => void;

  constructor(divider: DividerFrameSequencerSource) {
    this.frameSequencer = new DmgApuFrameSequencer({
      pulse1: this.pulse1,
      pulse2: this.pulse2,
      wave: this.wave,
      noise: this.noise,
    });
    this.unsubscribeFrameClock = divider.addApuFrameSequencerListener(
      () => this.frameSequencer.clock(),
    );
  }

  /** Advance all channel frequency generators by CPU T-cycles. */
  tick(tCycles: number): void {
    this.pulse1.tick(tCycles);
    this.pulse2.tick(tCycles);
    this.wave.tick(tCycles);
    this.noise.tick(tCycles);
  }

  /** The next frame-sequencer step that will be executed. */
  getFrameSequencerStep(): number {
    return this.frameSequencer.getStep();
  }

  /** Detach this APU from the system divider when the machine is disposed. */
  dispose(): void {
    this.unsubscribeFrameClock();
  }

  read8(address: number): number {
    if (address >= WAVE_RAM_START && address <= WAVE_RAM_END) {
      return this.wave.read8(address);
    }

    if (this.isAddressIn(address, NR10_ADDRESS, NR14_ADDRESS)) return this.pulse1.read8(address);
    if (this.isAddressIn(address, NR21_ADDRESS, NR24_ADDRESS)) return this.pulse2.read8(address);
    if (this.isAddressIn(address, NR30_ADDRESS, NR34_ADDRESS)) return this.wave.read8(address);
    if (this.isAddressIn(address, NR41_ADDRESS, NR44_ADDRESS)) return this.noise.read8(address);

    throw new RangeError(`Unsupported DMG APU register address: 0x${address.toString(16)}.`);
  }

  write8(address: number, value: number): void {
    if (address >= WAVE_RAM_START && address <= WAVE_RAM_END) {
      this.wave.write8(address, value);
      return;
    }

    if (this.isAddressIn(address, NR10_ADDRESS, NR14_ADDRESS)) {
      this.pulse1.write8(address, value);
      return;
    }
    if (this.isAddressIn(address, NR21_ADDRESS, NR24_ADDRESS)) {
      this.pulse2.write8(address, value);
      return;
    }
    if (this.isAddressIn(address, NR30_ADDRESS, NR34_ADDRESS)) {
      this.wave.write8(address, value);
      return;
    }
    if (this.isAddressIn(address, NR41_ADDRESS, NR44_ADDRESS)) {
      this.noise.write8(address, value);
      return;
    }

    throw new RangeError(`Unsupported DMG APU register address: 0x${address.toString(16)}.`);
  }

  private isAddressIn(address: number, start: number, end: number): boolean {
    return address >= start && address <= end;
  }
}
