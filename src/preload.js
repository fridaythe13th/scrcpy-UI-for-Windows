import { contextBridge, ipcRenderer, webUtils } from 'electron';

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('mirror', {
  getState: call('state'),
  refresh: call('refresh'),
  connectWifi: call('connect-wifi'),
  disconnectWifi: call('disconnect-wifi'),
  dropPoint: call('drop-point'),
  start: call('session-start'),
  stop: call('session-stop'),
  send: (id, message) => ipcRenderer.send('session-control', id, message),
  paste: (id) => ipcRenderer.send('session-paste', id),
  screenshot: call('screenshot'),
  sendFiles: (id, files) => ipcRenderer.invoke('send-files', id, files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  showFile: call('show-file'),
  onDevices: (cb) => ipcRenderer.on('devices', (_e, state) => cb(state)),
  onSession: (cb) => ipcRenderer.on('session', (_e, id, event, data) => cb(id, event, data)),
});
