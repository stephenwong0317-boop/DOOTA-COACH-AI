const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dotaCoachDesktop", {
  isDesktop: true,
  setClickThrough: (ignore) => ipcRenderer.invoke("overlay:set-click-through", Boolean(ignore)),
  toggleOverlay: () => ipcRenderer.invoke("overlay:toggle-visible"),
  toggleMinimap: () => ipcRenderer.invoke("minimap:toggle"),
  getMinimapStatus: () => ipcRenderer.invoke("minimap:get-status"),
  getPrefs: () => ipcRenderer.invoke("coach:get-prefs"),
  openDashboard: () => ipcRenderer.invoke("dashboard:open"),
  triggerTestCallout: () => ipcRenderer.invoke("coach:test-callout"),
  installGsiConfig: (endpointUrl) => ipcRenderer.invoke("gsi:install-config", endpointUrl),
  getDotaGsiPaths: () => ipcRenderer.invoke("gsi:get-paths"),
  onPrefsUpdated: (cb) => {
    const handler = (_event, prefs) => cb(prefs);
    ipcRenderer.on("coach:prefs-updated", handler);
    return () => ipcRenderer.removeListener("coach:prefs-updated", handler);
  },
  onMinimapStatusUpdated: (cb) => {
    const handler = (_event, status) => cb(status);
    ipcRenderer.on("minimap:status-updated", handler);
    return () => ipcRenderer.removeListener("minimap:status-updated", handler);
  },
  onTestCallout: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on("coach:test-callout", handler);
    return () => ipcRenderer.removeListener("coach:test-callout", handler);
  },
});
