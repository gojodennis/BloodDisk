const { app, BrowserWindow, dialog, ipcMain, utilityProcess } = require('electron')
const path = require('node:path')

let win, worker, origin, closing = false
app.setAppUserModelId('BloodDisk.Desktop')
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  app.whenReady().then(launch).catch(fail)
}

function fail(error) {
  if (closing) return
  dialog.showErrorBox('BloodDisk', String(error))
  app.quit()
}

function launch() {
  win = new BrowserWindow({
    title: 'BloodDisk', width: 1340, height: 900, minWidth: 720, minHeight: 580,
    backgroundColor: '#f4f3ee', show: false, icon: path.join(__dirname,'blooddisk.ico'),
    webPreferences: {
      preload: path.join(__dirname,'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false
    }
  })
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents,_permission,respond)=>respond(false))
  win.once('ready-to-show', () => win.show())
  ipcMain.handle('blooddisk:folder', async event => {
    if (event.senderFrame !== win.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin) return null
    const choice = await dialog.showOpenDialog(win, {
      title: 'Choose a folder to scan', properties: ['openDirectory']
    })
    return choice.canceled ? null : choice.filePaths[0]
  })
  worker = utilityProcess.fork(path.join(__dirname,'app.mjs'), ['dashboard','--no-open'],
    { serviceName:'BloodDisk storage', stdio:'pipe' })
  let errors = ''
  worker.stderr.on('data', chunk => { errors = (errors + chunk).slice(-1600) })
  worker.once('message', ({url}) => {
    origin = new URL(url).origin
    win.loadURL(url).catch(fail)
  })
  worker.on('exit', () => {
    worker = null
    if (closing) app.quit()
    else fail('Storage service stopped. Restart BloodDisk.\n'+errors)
  })
}

app.on('window-all-closed', () => app.quit())
app.on('before-quit', event => {
  if (!worker) return
  event.preventDefault()
  if (closing) return
  closing = true
  worker.postMessage('shutdown')
  setTimeout(() => worker?.kill(), 5000).unref()
})
