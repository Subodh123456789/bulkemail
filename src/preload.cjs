const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mailflow", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),
  testConnection: () => ipcRenderer.invoke("settings:test"),
  sendCampaign: (campaign) => ipcRenderer.invoke("campaign:send", campaign),
  cancelCampaign: () => ipcRenderer.invoke("campaign:cancel"),
  onProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("campaign:progress", listener);
    return () => ipcRenderer.removeListener("campaign:progress", listener);
  }
});
