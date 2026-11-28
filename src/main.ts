import "./style.css";
import { DmgEmulator } from "./system/emulator";
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { JoypadButton } from "./input/joypad";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Application root #app was not found.");

app.innerHTML = `
  <main class="app-shell" id="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">360</span>
        <div><h1>360Boy</h1><p>GAME BOY DMG EMULATOR</p></div>
      </div>
      <span class="hardware-tag">DMG · 8-BIT</span>
    </header>

    <section class="library-view" id="library-view">
      <div class="library-intro">
        <span class="eyebrow">360BOY GAME LIBRARY</span>
        <h2>مكتبة ألعابك</h2>
        <p id="folder-description">اختر مجلد الألعاب لعرض ملفاتك وتشغيلها.</p>
        <button class="load-button" id="choose-folder" type="button">اختيار مجلد الألعاب</button>
        <input id="folder-input" type="file" webkitdirectory directory multiple accept=".gb,.png,.jpg,.jpeg,.webp" />
        <small>أنشئ مجلدًا باسم 360Boy Games وانقل إليه ألعاب GB. يمكن إضافة صورة غلاف باسم ملف اللعبة.</small>
      </div>
      <div class="library-toolbar"><span class="eyebrow" id="library-count">NO GAMES FOUND</span><button id="change-folder" type="button">تغيير المجلد</button></div>
      <div class="game-grid" id="game-grid"></div>
      <p id="library-status" class="status">لم يتم اختيار مجلد بعد.</p>
    </section>
    <section class="workspace" id="workspace">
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
          <div class="play-toolbar" aria-label="Game controls">
            <button id="pause-button" disabled>PAUSE</button>
            <button id="reset-button" disabled>RESET</button>
            <button id="save-button" disabled>SAVE</button>
            <label for="save-input" class="save-load">LOAD</label>
            <input id="save-input" type="file" accept=".sav,application/octet-stream" />
          </div>
        </div>
      </section>

      <aside class="side-panel">
        <div class="panel-heading"><span class="eyebrow">CARTRIDGE SLOT</span><span class="slot-indicator" id="slot-indicator"></span></div>
        <label class="load-button" for="rom-input">LOAD ROM FILE</label>
        <input id="rom-input" type="file" accept=".gb,.gbc,application/octet-stream" />
        <label class="boot-rom-button" for="boot-rom-input" id="boot-rom-label">OPTIONAL DMG BOOT ROM · NONE</label>
        <input id="boot-rom-input" type="file" accept=".bin,application/octet-stream" />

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
let activeSaveKey: string | null = null;
let autosaveFrame = 0;
let saveDatabasePromise: Promise<IDBDatabase> | null = null;

function openSaveDatabase(): Promise<IDBDatabase> {
  if (saveDatabasePromise) return saveDatabasePromise;
  saveDatabasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("360boy-saves", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("saves")) request.result.createObjectStore("saves");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return saveDatabasePromise;
}

async function restoreBatterySave(target: DmgEmulator, key: string): Promise<void> {
  if (!target.cartridge.header.battery) return;
  try {
    const db = await openSaveDatabase();
    const stored = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction("saves", "readonly").objectStore("saves").get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (stored instanceof Uint8Array) target.cartridge.importSave(stored);
    else if (stored instanceof ArrayBuffer) target.cartridge.importSave(new Uint8Array(stored));
  } catch {
    setStatus("LOCAL SAVE UNAVAILABLE · MANUAL SAVE STILL WORKS");
  }
}

async function persistBatterySave(): Promise<void> {
  const target = machine;
  const key = activeSaveKey;
  if (!target || !key || !target.cartridge.header.battery) return;
  try {
    const db = await openSaveDatabase();
    const save = target.cartridge.exportSave();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("saves", "readwrite");
      transaction.objectStore("saves").put(save, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch {
    setStatus("AUTO-SAVE FAILED · USE MANUAL SAVE");
  }
}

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
    if (machine.cartridge.header.battery && machine.ppu.frame - autosaveFrame >= 120) {
      autosaveFrame = machine.ppu.frame;
      void persistBatterySave();
    }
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
    void persistBatterySave();
    loadedRom = bytes;
    machine = createMachine(bytes);
    machine.renderer.clear(0);
    running = false;
    activeSaveKey = file.name.toLowerCase() + "|" + machine.cartridge.header.title.toUpperCase();
    autosaveFrame = machine.ppu.frame;
    previousTime = 0;
    rtcPreviousTime = performance.now();
    cycleBudget = 0;
    message.hidden = true;
    libraryView.hidden = true;
    workspace.classList.add("playing");
    document.querySelector("#app-shell")!.classList.add("game-mode");
    // Orientation locking is most reliable after entering fullscreen on mobile browsers.
    try {
      const shell = document.querySelector<HTMLElement>("#app-shell");
      if (!document.fullscreenElement && shell?.requestFullscreen) await shell.requestFullscreen();
    } catch { /* fullscreen can be denied; CSS still adapts after manual rotation */ }
    try {
      if (Capacitor.isNativePlatform()) {
        await SafFolderPicker.setOrientation({ orientation: "landscape" });
      } else {
        await (screen.orientation as ScreenOrientation & { lock?: (value:string)=>Promise<void> }).lock?.("landscape");
      }
    } catch { /* orientation may be restricted by the host device */ }
    const restoreTarget = machine;
    const restoreKey = activeSaveKey;
    if (restoreTarget && restoreKey) await restoreBatterySave(restoreTarget, restoreKey);
    if (machine !== restoreTarget) return;
    running = true;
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


type NativeGame = { name: string; uri: string; size: number };
type SafFolderPickerPlugin = {
  pickFolder(): Promise<{ name: string; uri: string; games: NativeGame[] }>;
  readGame(options: { uri: string }): Promise<{ base64: string }>;
  getSavedFolder(): Promise<{ name?: string; uri?: string; games?: NativeGame[] }>;
  setOrientation(options: { orientation: "portrait" | "landscape" }): Promise<void>;
};
const SafFolderPicker = registerPlugin<SafFolderPickerPlugin>("SafFolderPicker");
if (Capacitor.isNativePlatform()) {
  void SafFolderPicker.setOrientation({ orientation: "portrait" }).catch(() => undefined);
}
async function loadNativeGame(game: NativeGame): Promise<void> {
  try {
    libraryStatus.textContent = "جارٍ تحميل " + game.name + "…";
    const result = await SafFolderPicker.readGame({ uri: game.uri });
    const binary = atob(result.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const file = new File([bytes], game.name, { type: "application/octet-stream" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (error) {
    libraryStatus.textContent = "تعذر فتح اللعبة: " + (error instanceof Error ? error.message : String(error));
  }
}
async function showNativeGames(games: NativeGame[], folderName: string): Promise<void> {
  gameGrid.replaceChildren();
  document.querySelector("#folder-description")!.textContent = "المجلد: " + folderName + " · اختر لعبة للبدء.";
  document.querySelector("#library-count")!.textContent = games.length + " GAME(S)";
  for (const game of games) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "game-card";
    const title = game.name.replace(/\.gb$/i, "");
    const img = document.createElement("img");
    img.className = "game-cover";
    img.alt = "غلاف " + title;
    img.src = libraryCover(title);
    const name = document.createElement("strong");
    name.textContent = title;
    const date = document.createElement("small");
    date.textContent = releaseLabel(title);
    card.append(img, name, date);
    card.addEventListener("click", () => void loadNativeGame(game));
    gameGrid.append(card);
  }
  libraryStatus.textContent = games.length ? "تم الوصول للمجلد. اختر لعبة للبدء." : "المجلد لا يحتوي على ملفات .gb.";
}

const folderInput = document.querySelector<HTMLInputElement>("#folder-input")!;
const libraryView = document.querySelector<HTMLElement>("#library-view")!;
const workspace = document.querySelector<HTMLElement>("#workspace")!;
const gameGrid = document.querySelector<HTMLDivElement>("#game-grid")!;
const libraryStatus = document.querySelector<HTMLElement>("#library-status")!;
type DirEntry = { name: string; kind: string; getFile(): Promise<File>; values(): AsyncIterableIterator<DirEntry> };
type DirHandle = { name: string; values(): AsyncIterableIterator<DirEntry>; queryPermission(o:{mode:string}):Promise<string>; requestPermission(o:{mode:string}):Promise<string> };
type DirPickerWindow = Window & { showDirectoryPicker?: () => Promise<DirHandle> };
const releaseDates: Record<string,string> = {
  "SUPER MARIO LAND":"1989-04-21","TETRIS":"1989-06-14","DR. MARIO":"1990-07-27",
  "THE LEGEND OF ZELDA":"1993-06-06","KIRBY'S DREAM LAND":"1992-04-27",
  "METROID II":"1991-11-21","DONKEY KONG":"1994-06-14"
};
function libraryCover(title: string): string {
  const safe = title.replace(/[<>&"]/g,"").slice(0,24);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="380"><rect width="300" height="380" rx="18" fill="#263d25"/><rect x="18" y="18" width="264" height="344" rx="12" fill="none" stroke="#b9d59a"/><text x="150" y="62" fill="#d7efbd" font-size="24" text-anchor="middle" font-family="monospace">360Boy</text><rect x="48" y="95" width="204" height="170" rx="10" fill="#9bbc0f"/><path d="M88 220h124M105 185h90M125 150h50" stroke="#263d16" stroke-width="12" stroke-linecap="round"/><text x="150" y="310" fill="#f0f4e8" font-size="16" text-anchor="middle" font-family="monospace">'+safe+'</text><text x="150" y="340" fill="#b9d59a" font-size="11" text-anchor="middle">GAME BOY · DMG</text></svg>';
  return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
}
function parseGameTitle(file: File, bytes: Uint8Array): string {
  let title = "";
  for(let i=0x134;i<0x144&&bytes[i]!==0;i++) title += String.fromCharCode(bytes[i]);
  return title.trim() || file.name.replace(/\.gb$/i,"");
}
function releaseLabel(title: string): string {
  const date = releaseDates[title.trim().toUpperCase()];
  return date ? new Date(date+"T00:00:00").toLocaleDateString("ar-SA",{year:"numeric",month:"long",day:"numeric",timeZone:"UTC"}) : "تاريخ الإصدار غير متوفر";
}
async function showGames(files: File[], folderName: string): Promise<void> {
  gameGrid.replaceChildren();
  const roms = files.filter(file => /\.gb$/i.test(file.name));
  document.querySelector("#folder-description")!.textContent = "المجلد: "+folderName+" · اختر لعبة للبدء.";
  document.querySelector("#library-count")!.textContent = roms.length+" GAME(S)";
  for(const file of roms) {
    const card=document.createElement("button"); card.type="button"; card.className="game-card";
    const title=parseGameTitle(file,new Uint8Array(await file.arrayBuffer()));
    const stem=file.name.replace(/\.gb$/i,"").toLowerCase();
    const coverFile=files.find(item => item.name.toLowerCase().startsWith(stem+".") && /\.(png|jpe?g|webp)$/i.test(item.name));
    const img=document.createElement("img"); img.className="game-cover"; img.alt="غلاف "+title; img.src=coverFile?URL.createObjectURL(coverFile):libraryCover(title);
    const name=document.createElement("strong"); name.textContent=title;
    const date=document.createElement("small"); date.textContent=releaseLabel(title);
    card.append(img,name,date);
    card.addEventListener("click",()=>{ const transfer=new DataTransfer(); transfer.items.add(file); input.files=transfer.files; input.dispatchEvent(new Event("change",{bubbles:true})); });
    gameGrid.append(card);
  }
  libraryStatus.textContent = roms.length ? "تم فحص المجلد. اختر لعبة لبدء التشغيل." : "لم يتم العثور على ملفات .gb.";
}
async function saveFolderHandle(handle: DirHandle): Promise<void> {
  try {
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{const q=indexedDB.open("360boy-library",1);q.onupgradeneeded=()=>q.result.createObjectStore("settings");q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
    await new Promise<void>((resolve,reject)=>{const tx=db.transaction("settings","readwrite");tx.objectStore("settings").put(handle,"games-folder");tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);}); db.close();
  } catch { /* folder access remains available for this session */ }
}
async function scanFolder(handle: DirHandle): Promise<void> {
  const files:File[]=[];
  for await(const entry of handle.values()) if(entry.kind==="file") files.push(await entry.getFile());
  showGames(files,handle.name);
}
async function chooseGamesFolder(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      libraryStatus.textContent = "جارٍ فتح مستكشف ملفات أندرويد…";
      const selected = await SafFolderPicker.pickFolder();
      await showNativeGames(selected.games, selected.name);
      return;
    } catch (error) {
      libraryStatus.textContent = "لم يتم اختيار مجلد أو تعذر فتحه: " + (error instanceof Error ? error.message : String(error));
      return;
    }
  }
  const picker=(window as DirPickerWindow).showDirectoryPicker;
  if(picker) {
    try {
      const handle=await picker();
      if(await handle.requestPermission({mode:"read"})!=="granted"){libraryStatus.textContent="إذن قراءة المجلد غير متاح.";return;}
      await saveFolderHandle(handle); await scanFolder(handle);
    } catch(error) { if((error as DOMException).name!=="AbortError") libraryStatus.textContent="تعذر فتح المجلد: "+String(error); }
  } else folderInput.click();
}
document.querySelector("#choose-folder")!.addEventListener("click",chooseGamesFolder);
document.querySelector("#change-folder")!.addEventListener("click",chooseGamesFolder);
folderInput.addEventListener("change",()=>{
  const files=Array.from(folderInput.files||[]);
  showGames(files,files[0]?.webkitRelativePath.split("/")[0]||"Games");
});
async function restoreSavedGamesFolder(): Promise<void> {
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open("360boy-library", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("settings");
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    const handle = await new Promise<DirHandle | undefined>((resolve, reject) => {
      const q = db.transaction("settings").objectStore("settings").get("games-folder");
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    db.close();
    if (handle && await handle.queryPermission({ mode: "read" }) === "granted") {
      await scanFolder(handle);
    }
  } catch {
    // Browsers without persistent folder permissions use the folder picker fallback.
  }
}
void restoreSavedGamesFolder();

// Android may recreate the WebView while the system folder picker is open.
// Restore the SAF selection from native persistent storage on every app launch.
if (Capacitor.isNativePlatform()) {
  void SafFolderPicker.getSavedFolder().then(selected => {
    if (selected.name) void showNativeGames(selected.games ?? [], selected.name);
  }).catch(error => {
    libraryStatus.textContent = "تعذرت استعادة مجلد الألعاب: " +
      (error instanceof Error ? error.message : String(error));
  });
}

saveButton.addEventListener("click", () => {
  if (!machine) return;
  const saveData = machine.cartridge.exportSave();
  void persistBatterySave();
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
    void persistBatterySave();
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
    autosaveFrame = machine.ppu.frame;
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
window.addEventListener("pagehide", () => { void persistBatterySave(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void persistBatterySave();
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
