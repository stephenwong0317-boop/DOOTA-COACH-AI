const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dotaCoachDesktop", {
  isDesktop: true,
  setClickThrough: (ignore) => ipcRenderer.invoke("overlay:set-click-through", Boolean(ignore)),
  toggleOverlay: () => ipcRenderer.invoke("overlay:toggle-visible"),
  installGsiConfig: (endpointUrl) => ipcRenderer.invoke("gsi:install-config", endpointUrl),
  getDotaGsiPaths: () => ipcRenderer.invoke("gsi:get-paths"),
});
