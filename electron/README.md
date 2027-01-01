# Personal Dota Coach — Desktop Overlay (Windows & macOS)

This folder contains the cross-platform **Electron** shell that floats the Personal Dota Coach HUD directly over Dota 2 in **Borderless Windowed** mode using only official Valve Game State Integration (GSI) — no memory reading, no injection, no input automation.

## Quick Start

1. Install dependencies (including Electron when running locally on desktop):
   ```bash
   npm install
   npm install -D electron electron-builder
   ```
2. Start the local GSI + coaching server:
   ```bash
   npm run dev
   ```
3. Launch the transparent always-on-top overlay in a second terminal:
   ```bash
   npm run electron:dev
   ```

On first launch, `electron/install-gsi-config.cjs` automatically writes `gamestate_integration_personal_coach.cfg` into your Steam Dota 2 `cfg/gamestate_integration/` directory.

## Hotkeys

- **F9** — Show / hide the live overlay without stealing focus from Dota 2
- **F10** — Toggle click-through mode so you can drag/interact with overlay modules

## Dota 2 Settings

- Set Display Mode to **Borderless Window**
- Optional launch option: `-gamestateintegration`
- Optional minimap/top-bar screen reading uses standard OS window capture only when explicitly enabled in Settings.
