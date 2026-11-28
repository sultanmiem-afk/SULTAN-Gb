import type { SerialLink, DmgSerialPort } from "./serial";

/**
 * Connects two DMG serial ports. The port using the internal clock drives each
 * edge; the peer is shifted by that edge using its current outgoing bit.
 */
export class DmgSerialCable {
  private left: DmgSerialPort | null = null;
  private right: DmgSerialPort | null = null;

  readonly endpointA: SerialLink = {
    exchangeBit: outgoing => this.exchange(this.left, this.right, outgoing),
  };

  readonly endpointB: SerialLink = {
    exchangeBit: outgoing => this.exchange(this.right, this.left, outgoing),
  };

  attach(left: DmgSerialPort, right: DmgSerialPort): void {
    if (left === right) throw new Error("A serial cable requires two different ports.");
    this.left = left;
    this.right = right;
  }

  detach(): void {
    this.left = null;
    this.right = null;
  }

  private exchange(
    driver: DmgSerialPort | null,
    peer: DmgSerialPort | null,
    outgoing: number,
  ): number {
    if (!driver || !peer) return 1;
    const incoming = peer.peekOutputBit();
    peer.clockExternalBit(outgoing);
    return incoming;
  }
}
