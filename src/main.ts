import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("Application root #app was not found.");
}

app.innerHTML = `
  <main class="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">P</span>
        <div>
          <h1>POCKET-DMG</h1>
          <p>GAME BOY EMULATOR</p>
        </div>
      </div>
      <span class="hardware-tag">DMG · 8-BIT</span>
    </header>

    <section class="console-panel" aria-label="Game Boy display">
      <div class="screen-frame">
        <div class="screen-bezel">
          <div class="screen">
            <canvas id="display" width="160" height="144"
              aria-label="Game Boy screen"></canvas>
            <div class="screen-message">
              <span class="status-dot"></span>
              <p>EMULATION CORE NOT IMPLEMENTED</p>
              <small>PHASE 1 · FOUNDATION</small>
            </div>
          </div>
        </div>
        <div class="screen-caption">DOT MATRIX WITH STEREO SOUND</div>
      </div>
    </section>

    <footer class="footer">
      <span>POCKET-DMG</span>
      <span>BUILT FROM SCRATCH</span>
    </footer>
  </main>
`;
