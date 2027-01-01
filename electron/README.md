# Personal Dota Coach — One-Click Desktop App (Windows & macOS)

This app starts the **local Valve Dota 2 GSI server**, auto-installs `gamestate_integration_personal_coach.cfg`, and floats the **transparent click-through overlay** on top of Dota 2 in a **single click** — no multiple terminals needed.

## Easiest Way (One-Click Launcher)

- **Windows**: Double-click `Start-Personal-Dota-Coach.bat`
- **macOS**: Run `chmod +x Start-Personal-Dota-Coach.command` once, then double-click `Start-Personal-Dota-Coach.command`

On the very first launch it installs dependencies and builds automatically. After that, double-clicking launches everything immediately in seconds.

## Build a Standalone `.exe` / `.dmg` Installer

```bash
npm install
npm install -D electron electron-builder
npm run dist:win   # Windows one-click .exe + portable build (saved in release/)
npm run dist:mac   # macOS .dmg build (saved in release/)
```

## Hotkeys

- **F9** — Show / hide the overlay without stealing focus from Dota 2
- **F10** — Toggle click-through mode so you can interact with overlay panels

## Dota 2 Settings

- Video Mode: **Borderless Window**
- Restart Dota 2 once after first launch so Valve GSI loads the auto-installed `.cfg` file.
