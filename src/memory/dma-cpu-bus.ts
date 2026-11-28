import type { MemoryBus } from "./memory-bus";
import type { DmgOamDma } from "./dma";

/** CPU bus view while OAM DMA owns the external memory bus. */
export class DmgDmaCpuBus implements MemoryBus {
  constructor(private readonly bus: MemoryBus, private readonly dma: Pick<DmgOamDma, "isActive">) {}
  read8(address: number): number {
    if (this.dma.isActive && !this.isHram(address)) return 0xff;
    return this.bus.read8(address);
  }
  write8(address: number, value: number): void {
    if (this.dma.isActive && !this.isHram(address)) return;
    this.bus.write8(address, value);
  }
  private isHram(address: number): boolean { return address >= 0xff80 && address <= 0xfffe; }
}
