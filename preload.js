const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('framebox', {
  library: () => ipcRenderer.invoke('library'),
  recordingFiles: () => ipcRenderer.invoke('recording-files'),
  importVideos: files => ipcRenderer.invoke('import-videos',Array.from(files,file=>webUtils.getPathForFile(file))),
  select: ratio => ipcRenderer.invoke('select', ratio),
  selected: rect => ipcRenderer.send('selected', rect),
  cancelSelection: () => ipcRenderer.send('cancel-selection'),
  start: () => ipcRenderer.invoke('record-start'),
  stop: () => ipcRenderer.invoke('record-stop'),
  toggleCapture: () => ipcRenderer.invoke('capture-toggle'),
  startCapture: () => ipcRenderer.invoke('capture-start'),
  newCapture: () => ipcRenderer.invoke('capture-new'),
  frameMenu: open => ipcRenderer.invoke('frame-menu', open),
  dismissCapture: () => ipcRenderer.invoke('capture-dismiss'),
  savedRegions: () => ipcRenderer.invoke('regions-list'),
  displayLayout: () => ipcRenderer.invoke('display-layout'),
  useRegion: id => ipcRenderer.invoke('region-use', id),
  deleteRegion: id => ipcRenderer.invoke('region-delete', id),
  save: edit => ipcRenderer.invoke('save', edit),
  deleteRecording: id => ipcRenderer.invoke('delete-recording', id),
  copyRecording: id => ipcRenderer.invoke('copy-recording', id),
  folder: () => ipcRenderer.invoke('folder'),
  on: (name, callback) => {
    if (!['region','regions','display-layout','recording','recorded','error','capture-state','frame-menu'].includes(name)) return;
    const listener=(_,data)=>callback(data); ipcRenderer.on(name,listener);
    return ()=>ipcRenderer.removeListener(name,listener);
  }
});
