const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  generateDraft: (input) => ipcRenderer.invoke('model:draft', input),
  compareTargets: (input) => ipcRenderer.invoke('model:compare', input),
  suggestTargets: (input) => ipcRenderer.invoke('model:suggest-targets', input),
  analyzeJob: (input) => ipcRenderer.invoke('model:analyze-job', input),
  listModels: () => ipcRenderer.invoke('model:list'),
  listJobs: () => ipcRenderer.invoke('jobs:list'),
  saveJob: (data) => ipcRenderer.invoke('jobs:save', data),
  saveTracking: (id, tracking) => ipcRenderer.invoke('jobs:tracking', id, tracking),
  deleteJob: (id) => ipcRenderer.invoke('jobs:delete', id),
  replaceJobs: (jobs) => ipcRenderer.invoke('jobs:replace', jobs),
  getDemoData: () => ipcRenderer.invoke('demo:data'),
  saveFile: (data) => ipcRenderer.invoke('file:save', data),
  importBackup: () => ipcRenderer.invoke('file:import')
});
