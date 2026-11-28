import type { SerialLink, DmgSerialPort } from "./serial";

/**
 * Two-end DMG link cable. One endpoint supplies the internal clock; the peer
 * must select external clock mode. Each master edge shifts both endpoints.
 */
export class DmgSerialCable {
  readonly endpointA: SerialLink = { exchangeBit: outgoing => this.exchange("A", outgoing) };
  readonly endpointB: SerialLink = { exchangeBit: outgoing => this.exchange("B", outgoing) };
  private portA?: DmgSerialPort;
  private portB?: DmgSerialPort;

  attach(portA: DmgSerialPort, portB: DmgSerialPort): void {
    if (portA === portB) throw new RangeError("A serial cable requires two distinct ports.");
    this.portA = portA;
    this.portB = portB;
  }

  private exchange(side: "A" | "B", outgoing: number): number {
    const peer = side === "A" ? this.portB : this.portA;
    if (!peer || !peer.isTransferring || peer.usesInternalClock) return 1;
    const incoming = peer.peekOutputBit();
    peer.clockExternalBit(outgoing);
    return incoming;
  }
}
