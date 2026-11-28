import { DmgCpu } from "../cpu/cpu";
import { DmgApu } from "../audio/apu";
import { DmgCartridge } from "../cartridge/cartridge";
import { DmgHighRam } from "../memory/high-ram";
import { DmgInterruptEnable } from "../memory/interrupt-enable";
import { DmgInterruptFlags } from "../memory/interrupt-flags";
import { createDmgHardwareIo } from "../memory/hardware-io";
import { DmgMemoryBus } from "../memory/memory-bus";
import { DmgOam } from "../memory/oam";
import { DmgOamDma } from "../memory/dma";
import { DmgSerialPort, type SerialLink } from "../memory/serial";
import { DmgBootRom, DmgBootRomControl } from "../boot/boot-rom";
import { DmgDmaCpuBus } from "../memory/dma-cpu-bus";
import { DmgTimer } from "../memory/timer";
import { DmgUnusableMemory } from "../memory/unusable";
import { DmgVideoRam } from "../memory/video-ram";
import { DmgWorkRam } from "../memory/work-ram";
import { DmgJoypad } from "../input/joypad";
import { DmgPpuRegisters } from "../ppu/registers";
import { DmgPpuScanlineRenderer } from "../ppu/scanline-renderer";
import { DmgPpuTiming } from "../ppu/timing";

/** Wires the original DMG subsystems into one instruction-stepped machine. */
export class DmgEmulator {
  readonly cartridge: DmgCartridge;
  readonly cpu: DmgCpu;
  readonly interrupts: DmgInterruptFlags;
  readonly interruptEnable: DmgInterruptEnable;
  readonly timer: DmgTimer;
  readonly apu: DmgApu;
  readonly joypad: DmgJoypad;
  readonly videoRam: DmgVideoRam;
  readonly oam: DmgOam;
  readonly ppuRegisters: DmgPpuRegisters;
  readonly renderer: DmgPpuScanlineRenderer;
  readonly ppu: DmgPpuTiming;
  readonly dma: DmgOamDma;
  readonly serial: DmgSerialPort;
  readonly bootRom: DmgBootRom | undefined;
  readonly bootRomControl: DmgBootRomControl | undefined;
  readonly memory: DmgMemoryBus;

  constructor(rom: Uint8Array, postBoot = true, bootRomImage?: Uint8Array, serialLink?: SerialLink) {
    this.cartridge = new DmgCartridge(rom);
    this.bootRom = bootRomImage ? new DmgBootRom(bootRomImage, this.cartridge) : undefined;
    this.bootRomControl = this.bootRom ? new DmgBootRomControl(this.bootRom) : undefined;
    this.interrupts = new DmgInterruptFlags();
    this.interruptEnable = new DmgInterruptEnable();
    this.timer = new DmgTimer(this.interrupts);
    this.apu = new DmgApu({ read8: () => 0xff, write8: () => {} });
    this.apu.connectTimer(this.timer);
    this.joypad = new DmgJoypad(this.interrupts);
    this.serial = new DmgSerialPort(this.interrupts, serialLink);
    this.videoRam = new DmgVideoRam();
    this.oam = new DmgOam();
    this.ppuRegisters = new DmgPpuRegisters();
    this.renderer = new DmgPpuScanlineRenderer(this.ppuRegisters, this.videoRam, this.oam);
    this.ppu = new DmgPpuTiming(this.ppuRegisters, this.interrupts, this.renderer);
    if (postBoot && !this.bootRom) {
      this.ppuRegisters.write8(0xff40, 0x91);
      this.ppuRegisters.write8(0xff41, 0x80);
      this.ppuRegisters.write8(0xff47, 0xfc);
      this.ppuRegisters.write8(0xff48, 0xff);
      this.ppuRegisters.write8(0xff49, 0xff);
    }

    let memory: DmgMemoryBus;
    this.dma = new DmgOamDma({ read8: address => memory.read8ForDma(address) }, this.oam);
    const io = createDmgHardwareIo({
      fallback: { read8: () => 0xff, write8: () => {} },
      timer: this.timer, joypad: this.joypad, ppu: this.ppuRegisters,
      dma: this.dma, serial: this.serial, audio: this.apu,
      ...(this.bootRomControl ? { bootRomControl: this.bootRomControl } : {}),
    });
    memory = new DmgMemoryBus({
      cartridge: this.bootRom ?? this.cartridge, videoRam: this.videoRam, workRam: new DmgWorkRam(),
      oam: this.oam, unusable: new DmgUnusableMemory(), io,
      interruptFlags: this.interrupts, highRam: new DmgHighRam(),
      interruptEnable: this.interruptEnable,
    }, this.ppuRegisters);
    this.memory = memory;

    this.cpu = new DmgCpu(new DmgDmaCpuBus(this.memory, this.dma), {
      interruptFlags: this.interrupts,
      interruptEnable: this.interruptEnable,
      advanceHardware: tCycles => {
        this.timer.tick(tCycles);
        this.apu.tick(tCycles);
        this.dma.tick(tCycles);
        this.serial.tick(tCycles);
        this.ppu.step(tCycles / 4);
      },
    });
    this.cpu.reset(postBoot && !this.bootRom);
  }

  stepInstruction(): number { return this.cpu.step(); }

  runInstructions(count: number): number {
    if (!Number.isInteger(count) || count < 0) throw new RangeError("Instruction count must be a non-negative integer.");
    let cycles = 0;
    for (let i = 0; i < count; i += 1) cycles += this.stepInstruction();
    return cycles;
  }

  /** Run until the next VBlank edge, producing one complete visible frame. */
  runFrame(maxInstructions = 100_000): number {
    if (!Number.isInteger(maxInstructions) || maxInstructions < 1) {
      throw new RangeError("Maximum frame instruction count must be a positive integer.");
    }
    if (!this.ppuRegisters.lcdEnabled) {
      throw new Error("Cannot run a video frame while the LCD is disabled.");
    }
    const targetFrame = this.ppu.frame + 1;
    let cycles = 0;
    for (let instruction = 0; instruction < maxInstructions; instruction += 1) {
      cycles += this.stepInstruction();
      if (this.ppu.frame >= targetFrame) return cycles;
    }
    throw new Error(`Frame did not reach VBlank within ${maxInstructions} instructions.`);
  }
}
