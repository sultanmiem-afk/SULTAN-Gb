import type { MemoryMappedDevice } from "./memory-device";
import { DmgIoRegisters } from "./io-registers";
import { DmgTimer } from "./timer";
import { DmgJoypad } from "../input/joypad";
import { DmgPpuRegisters } from "../ppu/registers";
import { DmgOamDma } from "./dma";
import { DmgSerialPort } from "./serial";

export interface DmgHardwareIoDevices {
  readonly fallback: MemoryMappedDevice;
  readonly timer: DmgTimer;
  readonly joypad: DmgJoypad;
  readonly ppu: DmgPpuRegisters;
  readonly dma: DmgOamDma;
  readonly serial?: DmgSerialPort;
  readonly audio?: MemoryMappedDevice;
}

/** Builds the DMG FF00-FF7F I/O router from concrete hardware devices. */
export function createDmgHardwareIo(devices: DmgHardwareIoDevices): DmgIoRegisters {
  return new DmgIoRegisters([
    { start: 0xff00, end: 0xff00, device: devices.joypad },
    ...(devices.serial ? [{ start: 0xff01, end: 0xff02, device: devices.serial }] : []),
    { start: 0xff04, end: 0xff07, device: devices.timer },
    { start: 0xff40, end: 0xff45, device: devices.ppu },
    { start: 0xff46, end: 0xff46, device: devices.dma },
    { start: 0xff47, end: 0xff4b, device: devices.ppu },
  ], devices.fallback, devices.audio);
}
