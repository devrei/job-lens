const { app, BrowserWindow, dialog, ipcMain, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { generateDraft, compareTargets, suggestTargets, analyzeJob, listModels } = require('./model');
const { createJobsStore } = require('./jobs-store');
const demoData = require('./data/fictional-cases.json');
const MAX_FILE_BYTES = 20_000_000;

// The app was called Job Spec Lens, and existing installs keep their profile,
// drafts and jobs.sqlite in that folder. Keep using it, unless the data path was
// already set elsewhere (the desktop smoke test points it at a temporary folder).
if (app.getPath('userData') === path.join(app.getPath('appData'), app.getName())) {
  app.setPath('userData', path.join(app.getPath('appData'), 'job-spec-lens'));
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 850,
    minHeight: 650,
    backgroundColor: '#f5f4ef',
    title: 'Job Lens',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.loadFile(path.join(__dirname, 'public', 'index.html'));
}

app.whenReady().then(() => {
  const jobs = createJobsStore(path.join(app.getPath('userData'), 'jobs.sqlite'));
  app.on('will-quit', () => jobs.close());
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  ipcMain.handle('model:draft', (_event, input) => generateDraft(input));
  ipcMain.handle('model:compare', (_event, input) => compareTargets(input));
  ipcMain.handle('model:suggest-targets', (_event, input) => suggestTargets(input));
  ipcMain.handle('model:analyze-job', (_event, input) => analyzeJob(input));
  ipcMain.handle('model:list', () => listModels());
  ipcMain.handle('jobs:list', () => jobs.list());
  ipcMain.handle('jobs:save', (_event, input) => jobs.save(input));
  ipcMain.handle('jobs:tracking', (_event, id, tracking) => jobs.updateTracking(id, tracking));
  ipcMain.handle('jobs:delete', (_event, id) => jobs.delete(id));
  ipcMain.handle('jobs:replace', (_event, data) => jobs.replace(data));
  ipcMain.handle('demo:data', () => demoData);
  ipcMain.handle('file:save', async (_event, { content, kind }) => {
    if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES ||
        !['resume', 'backup'].includes(kind)) {
      throw new Error('Invalid export data.');
    }
    const backup = kind === 'backup';
    const result = await dialog.showSaveDialog({
      title: backup ? 'Export your workspace' : 'Export resume',
      defaultPath: backup ? 'job-lens-backup.json' : 'resume.md',
      filters: [{ name: backup ? 'JSON' : 'Markdown', extensions: [backup ? 'json' : 'md'] }]
    });
    if (result.canceled || !result.filePath) return false;
    await fs.writeFile(result.filePath, content, 'utf8');
    return true;
  });
  ipcMain.handle('file:import', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Import workspace backup',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const file = await fs.open(result.filePaths[0], 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new Error('Choose a regular backup file.');
      if (stat.size > MAX_FILE_BYTES) throw new Error('Backup exceeds the 20 MB limit.');
      const buffer = Buffer.allocUnsafe(MAX_FILE_BYTES + 1);
      let size = 0;
      while (size < buffer.length) {
        const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > MAX_FILE_BYTES) throw new Error('Backup exceeds the 20 MB limit.');
      return buffer.toString('utf8', 0, size);
    } finally {
      await file.close();
    }
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error('Unable to start Job Lens:', error);
  dialog.showErrorBox('Unable to start Job Lens', `The app could not open its local workspace: ${error.message}`);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
