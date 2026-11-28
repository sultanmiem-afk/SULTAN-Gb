/**
 * Shared DMG pulse-channel primitives.
 *
 * Channel 1 and channel 2 use the same duty generator, frequency timer,
 * envelope period encoding, DAC enable rule, and input validation.
 */

export const PULSE_DUTY_PATTERNS = [
  [0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 1, 1, 1],
  [0, 1, 1, 1, 1, 1, 1, 0],
] as const;

export function pulsePeriodInTCycles(frequency: number): number {
  return (2048 - frequency) * 4;
}

export function pulseEnvelopePeriod(register: number): number {
  return register & 0x07;
}

export function pulseDacEnabled(envelopeRegister: number): boolean {
  return (envelopeRegister & 0xf8) !== 0;
}

export function pulseSampleLevel(
  enabled: boolean,
  dacEnabled: boolean,
  firstDutyStepMuted: boolean,
  dutyRegister: number,
  dutyPosition: number,
  envelopeVolume: number,
): number {
  if (!enabled || !dacEnabled || firstDutyStepMuted) return 0;
  const duty = (dutyRegister >>> 6) & 0x03;
  return PULSE_DUTY_PATTERNS[duty][dutyPosition] === 1 ? envelopeVolume : 0;
}

export function assertPulseByte(value: number, channel: 1 | 2): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(
      `Invalid Pulse ${channel} byte: ${value}. Expected 0x00-0xFF.`,
    );
  }
}

export function assertPulseCycles(tCycles: number): void {
  if (!Number.isInteger(tCycles) || tCycles < 0) {
    throw new RangeError(
      `Invalid T-cycle count: ${tCycles}. Expected a non-negative integer.`,
    );
  }
}
