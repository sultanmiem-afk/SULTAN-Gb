import "./style.css";
import { DmgEmulator } from "./system/emulator";
import type { JoypadButton } from "./input/joypad";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Application root #app was not found.");

app.innerHTML = `
  <main class="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">360</span>
        <div><h1>360Boy</h1><p>GAME BOY DMG EMULATOR</p></div>
      </div>
      <span class="hardware-tag">DMG · 8-BIT</span>
    </header>

    <section class="workspace">
      <section class="console-panel" aria-label="Game Boy console">
        <div class="screen-frame">
          <div class="screen-bezel">
            <div class="screen">
              <canvas id="display" width="160" height="144" aria-label="Game Boy display"></canvas>
              <div class="screen-message" id="screen-message">
                <span class="status-dot"></span>
                <p>INSERT A GAME CARTRIDGE</p>
                <small>LOAD A LEGALLY OBTAINED .GB ROM</small>
              </div>
            </div>
          </div>
          <div class="screen-caption">DOT MATRIX WITH STEREO SOUND</div>
        </div>
        <div class="console-controls">
          <div class="dpad" aria-label="Directional controls">
            <button data-button="up" class="dpad-up" aria-label="Up">▲</button>
            <button data-button="left" class="dpad-left" aria-label="Left">◀</button>
            <button data-button="right" class="dpad-right" aria-label="Right">▶</button>
            <button data-button="down" class="dpad-down" aria-label="Down">▼</button>
            <span class="dpad-center"></span>
          </div>
          <div class="action-pad">
            <button data-button="b" class="round-button b-button">B</button>
            <button data-button="a" class="round-button a-button">A</button>
          </div>
          <div class="system-buttons">
            <button data-button="select" class="pill-button">SELECT</button>
            <button data-button="start" class="pill-button">START</button>
          </div>
        </div>
      </section>

      <aside class="side-panel">
        <div class="panel-heading"><span class="eyebrow">CARTRIDGE SLOT</span><span class="slot-indicator" id="slot-indicator"></span></div>
        <label class="load-button" for="rom-input">LOAD ROM FILE</label>
        <input id="rom-input" type="file" accept=".gb,.gbc,application/octet-stream" />
        <label class="boot-rom-button" for="boot-rom-input" id="boot-rom-label">OPTIONAL DMG BOOT ROM · NONE</label>
        <input id="boot-rom-input" type="file" accept=".bin,application/octet-stream" />
        <div class="action-row">
          <button id="pause-button" disabled>PAUSE</button>
          <button id="reset-button" disabled>RESET</button>
        </div>
        <div class="action-row save-row">
          <button id="save-button" disabled>SAVE DATA</button>
          <label for="save-input" class="save-load">LOAD SAVE</label>
          <input id="save-input" type="file" accept=".sav,application/octet-stream" />
        </div>
        <div class="divider"></div>
        <span class="eyebrow">SYSTEM STATUS</span>
        <p class="status" id="status">WAITING FOR CARTRIDGE</p>
        <dl class="stats">
          <div><dt>GAME</dt><dd id="game-name">—</dd></div>
          <div><dt>MAPPER</dt><dd id="mapper">—</dd></div>
          <div><dt>CPU</dt><dd id="cpu-clock">0 T-CYCLES</dd></div>
          <div><dt>PPU</dt><dd id="ppu-mode">LCD OFF</dd></div>
        </dl>
        <div class="divider"></div>
        <span class="eyebrow">KEYBOARD</span>
        <p class="key-help">ARROWS: MOVE<br>Z: A · X: B<br>SHIFT: SELECT<br>ENTER: START</p>
        <p class="notice">ROM files stay in this browser session. No game files are included.</p>
      </aside>
    </section>

    <footer class="footer"><span>360Boy</span><span>DMG HARDWARE TARGET</span></footer>
  </main>
`;

const canvas = document.querySelector<HTMLCanvasElement>("#display")!;
const context = canvas.getContext("2d", { alpha: false })!;
const image = context.createImageData(160, 144);
const message = document.querySelector<HTMLDivElement>("#screen-message")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const input = document.querySelector<HTMLInputElement>("#rom-input")!;
const pauseButton = document.querySelector<HTMLButtonElement>("#pause-button")!;
const resetButton = document.querySelector<HTMLButtonElement>("#reset-button")!;
const saveButton = document.querySelector<HTMLButtonElement>("#save-button")!;
const saveInput = document.querySelector<HTMLInputElement>("#save-input")!;
const bootRomInput = document.querySelector<HTMLInputElement>("#boot-rom-input")!;
const bootRomLabel = document.querySelector<HTMLLabelElement>("#boot-rom-label")!;
const colors = [[15,56,15],[48,98,48],[139,172,15],[155,188,15]];
const keyMap: Record<string, JoypadButton> = {
  ArrowRight:"right", ArrowLeft:"left", ArrowUp:"up", ArrowDown:"down",
  z:"a", Z:"a", x:"b", X:"b", Shift:"select", Enter:"start",
};
let machine: DmgEmulator | null = null;
let loadedRom: Uint8Array | null = null;
let bootRomImage: Uint8Array | null = null;
let running = false;
let previousTime = 0;
let cycleBudget = 0;
let audioContext: AudioContext | null = null;
let rtcPreviousTime = 0;

function setStatus(value: string): void { status.textContent = value; }
function createMachine(rom: Uint8Array): DmgEmulator {
  return bootRomImage ? new DmgEmulator(rom, false, bootRomImage) : new DmgEmulator(rom, true);
}
function drawFrame(): void {
  if (!machine) return;
  const pixels = machine.renderer.framebuffer;
  for (let i = 0; i < pixels.length; i += 1) {
    const color = colors[pixels[i] & 3];
    const offset = i * 4;
    image.data[offset] = color[0];
    image.data[offset + 1] = color[1];
    image.data[offset + 2] = color[2];
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

function playAudio(): void {
  if (!machine || !audioContext || audioContext.state !== "running") return;
  const samples = machine.apu.drainSamples();
  const frames = samples.length >>> 1;
  if (frames === 0) return;
  const buffer = audioContext.createBuffer(2, frames, machine.apu.sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < frames; i += 1) { left[i] = samples[i * 2]; right[i] = samples[i * 2 + 1]; }
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(audioContext.destination);
  source.start();
}

function updateStats(): void {
  if (!machine) return;
  document.querySelector("#cpu-clock")!.textContent = machine.cpu.totalTCycles.toLocaleString() + " T-CYCLES";
  const mode = machine.ppuRegisters.mode;
  document.querySelector("#ppu-mode")!.textContent = machine.ppuRegisters.lcdEnabled ? "MODE " + mode + " · LY " + machine.ppuRegisters.ly : "LCD OFF";
}

function frame(time: number): void {
  requestAnimationFrame(frame);
  if (!machine) { previousTime = time; rtcPreviousTime = time; return; }
  if (rtcPreviousTime === 0) rtcPreviousTime = time;
  const rtcSeconds = Math.floor((time - rtcPreviousTime) / 1000);
  if (rtcSeconds > 0) {
    machine.cartridge.tickRtc(rtcSeconds);
    rtcPreviousTime += rtcSeconds * 1000;
  }
  if (!running) { previousTime = time; return; }
  if (previousTime === 0) previousTime = time;
  const elapsed = Math.min(100, time - previousTime);
  previousTime = time;
  cycleBudget += elapsed * 4194304 / 1000;
  let spent = 0;
  try {
    while (cycleBudget >= 4 && spent < 100000) {
      const cycles = machine.stepInstruction();
      if (cycles === 0) {
        // STOP suspends the DMG oscillator. Avoid a zero-cycle animation-loop
        // spin; a joypad edge will wake the CPU on a later frame.
        cycleBudget = 0;
        setStatus("CPU STOPPED · WAITING FOR JOYPAD");
        break;
      }
      cycleBudget -= cycles;
      spent += cycles;
    }
    drawFrame();
    playAudio();
    updateStats();
  } catch (error) {
    running = false;
    pauseButton.textContent = "RESUME";
    setStatus("EMULATION PAUSED: " + (error instanceof Error ? error.message : String(error)));
  }
}
requestAnimationFrame(frame);

bootRomInput.addEventListener("change", async () => {
  const file = bootRomInput.files?.[0];
  if (!file) return;
  try {
    const image = new Uint8Array(await file.arrayBuffer());
    if (image.length !== 0x100) throw new RangeError("DMG boot ROM must be exactly 256 bytes.");
    bootRomImage = image;
    bootRomLabel.textContent = "OPTIONAL DMG BOOT ROM · LOADED";
    if (loadedRom) {
      const save = machine?.cartridge.exportSave();
      machine = createMachine(loadedRom);
      if (save) machine.cartridge.importSave(save);
      running = true;
      previousTime = 0;
      cycleBudget = 0;
      pauseButton.textContent = "PAUSE";
      setStatus("BOOT ROM ENABLED · RESTARTED");
    } else {
      setStatus("BOOT ROM READY · LOAD A CARTRIDGE");
    }
  } catch (error) {
    setStatus("BOOT ROM ERROR: " + (error instanceof Error ? error.message : String(error)));
  }
});

input.addEventListener("change", async () => {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    loadedRom = bytes;
    machine = createMachine(bytes);
    machine.renderer.clear(0);
    running = true;
    previousTime = 0;
    rtcPreviousTime = performance.now();
    cycleBudget = 0;
    message.hidden = true;
    pauseButton.disabled = false;
    resetButton.disabled = false;
    saveButton.disabled = false;
    pauseButton.textContent = "PAUSE";
    document.querySelector("#game-name")!.textContent = machine.cartridge.header.title || file.name;
    document.querySelector("#mapper")!.textContent = machine.cartridge.header.mapper;
    document.querySelector("#slot-indicator")!.classList.add("loaded");
    setStatus("CARTRIDGE READY · RUNNING");
    if ("AudioContext" in window) {
      audioContext ??= new AudioContext({ sampleRate: machine.apu.sampleRate });
      await audioContext.resume();
    }
  } catch (error) {
    machine = null;
    loadedRom = null;
    setStatus("LOAD ERROR: " + (error instanceof Error ? error.message : String(error)));
  }
});

saveButton.addEventListener("click", () => {
  if (!machine) return;
  const saveData = machine.cartridge.exportSave();
  const saveBuffer = new ArrayBuffer(saveData.byteLength);
  new Uint8Array(saveBuffer).set(saveData);
  const blob = new Blob([saveBuffer], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = (machine.cartridge.header.title || "360Boy") + ".sav";
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus("CARTRIDGE SAVE EXPORTED");
});
saveInput.addEventListener("change", async () => {
  const file = saveInput.files?.[0];
  if (!file || !machine) return;
  try {
    machine.cartridge.importSave(new Uint8Array(await file.arrayBuffer()));
    setStatus("CARTRIDGE SAVE LOADED");
  } catch (error) {
    setStatus("SAVE LOAD ERROR: " + (error instanceof Error ? error.message : String(error)));
  }
});

pauseButton.addEventListener("click", () => {
  if (!machine) return;
  running = !running;
  pauseButton.textContent = running ? "PAUSE" : "RESUME";
  setStatus(running ? "EMULATION RUNNING" : "EMULATION PAUSED");
  previousTime = 0;
});
resetButton.addEventListener("click", () => {
  if (!loadedRom) return;
  try {
    const save = machine?.cartridge.exportSave();
    machine = createMachine(loadedRom);
    if (save) machine.cartridge.importSave(save);
    running = true;
    previousTime = 0;
    rtcPreviousTime = performance.now();
    cycleBudget = 0;
    pauseButton.textContent = "PAUSE";
    setStatus("MACHINE RESET · RUNNING");
    drawFrame();
  } catch (error) {
    running = false;
    setStatus("RESET ERROR: " + (error instanceof Error ? error.message : String(error)));
  }
});

function setButton(button: JoypadButton, pressed: boolean): void {
  machine?.joypad.setButton(button, pressed);
  document.querySelectorAll<HTMLButtonElement>(`[data-button="${button}"]`).forEach(element => {
    element.classList.toggle("pressed", pressed);
  });
}

window.addEventListener("keydown", event => {
  const button = keyMap[event.key];
  if (!button) return;
  event.preventDefault();
  setButton(button, true);
});
window.addEventListener("keyup", event => {
  const button = keyMap[event.key];
  if (button) { event.preventDefault(); setButton(button, false); }
});
window.addEventListener("blur", () => {
  machine?.joypad.releaseAll();
  document.querySelectorAll<HTMLButtonElement>("[data-button]").forEach(element => element.classList.remove("pressed"));
});
document.querySelectorAll<HTMLButtonElement>("[data-button]").forEach(element => {
  const button = element.dataset.button as JoypadButton;
  element.addEventListener("pointerdown", event => { event.preventDefault(); setButton(button, true); });
  for (const name of ["pointerup", "pointerleave", "pointercancel"]) element.addEventListener(name, () => setButton(button, false));
});
