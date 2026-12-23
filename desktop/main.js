// Desktop shell: serves the web UI from a fixed local address (so the login stays saved)
// and runs the Stremio streaming server next to it.
const { app, BrowserWindow, Menu, session, shell, dialog } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const updater = require('./updater');

if (process.env.IKILI_PROFILE) app.setPath('userData', process.env.IKILI_PROFILE);

const UI_PORT = Number(process.env.IKILI_PORT) || 11490;
const UI_ORIGIN = `http://127.0.0.1:${UI_PORT}`;
const SERVER_URL = 'http://127.0.0.1:11470';
const RESOURCES = path.join(__dirname, 'resources');
const UI_ROOT = path.join(RESOURCES, 'ui');
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
};

let window = null;
let server = null;
let quitting = false;

const serveUi = () => new Promise((resolve, reject) => {
    http.createServer((request, response) => {
        // refuse other host names, so a web page cannot reach this through DNS rebinding
        if (request.headers.host !== `127.0.0.1:${UI_PORT}`) return response.writeHead(403).end();
        let file;
        try {
            file = path.join(UI_ROOT, path.normalize(decodeURIComponent(new URL(request.url, UI_ORIGIN).pathname)));
        } catch {
            return response.writeHead(400).end();
        }
        if (file !== UI_ROOT && !file.startsWith(UI_ROOT + path.sep)) return response.writeHead(403).end();
        if (file.replace(/[\\/]+$/, '') === UI_ROOT) file = path.join(UI_ROOT, 'index.html');
        fs.readFile(file, (error, data) => {
            if (error) return response.writeHead(404).end();
            response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(data);
        });
    }).once('error', reject).listen(UI_PORT, '127.0.0.1', resolve);
});

const serverAlive = () => new Promise((resolve) => {
    const request = http.get(`${SERVER_URL}/settings`, { timeout: 2000 }, (response) => {
        response.resume();
        resolve(response.statusCode === 200);
    });
    request.on('error', () => resolve(false));
    request.on('timeout', () => request.destroy());
});

// When the official app is open its server already answers on this port, so that one is used.
const keepServer = async () => {
    if (!quitting && !server && !await serverAlive()) {
        const data = path.join(app.getPath('userData'), 'server');
        fs.mkdirSync(data, { recursive: true });
        const log = fs.openSync(path.join(data, 'server.log'), 'w');
        server = spawn(process.execPath, [path.join(RESOURCES, 'server', 'server.js')], {
            env: {
                ...process.env,
                ELECTRON_RUN_AS_NODE: '1',
                APP_PATH: data,
                CASTING_DISABLED: '1',
                FFMPEG_BIN: require('@ffmpeg-installer/ffmpeg').path,
                FFPROBE_BIN: require('@ffprobe-installer/ffprobe').path,
            },
            stdio: ['ignore', log, log],
        });
        fs.closeSync(log);
        server.on('error', (error) => console.error('Streaming server', error));
        server.on('exit', () => server = null);
    }
    if (!quitting) setTimeout(keepServer, 5000);
};

const isWeb = (url) => /^https?:\/\//.test(url);

const createWindow = () => {
    window = new BrowserWindow({
        width: 1440, height: 900, minWidth: 900, minHeight: 560,
        backgroundColor: '#0c0b11',
        title: 'Ikili',
        webPreferences: {
            contextIsolation: true, sandbox: true, nodeIntegration: false,
            backgroundThrottling: false,
            autoplayPolicy: 'no-user-gesture-required',
        },
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
        if (isWeb(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event, url) => {
        if (new URL(url).origin === UI_ORIGIN) return;
        event.preventDefault();
        if (isWeb(url)) shell.openExternal(url);
    });
    window.on('closed', () => window = null);
    window.loadURL(UI_ORIGIN);
};

const setupSession = () => {
    // The streaming server only answers Stremio's own web addresses. Only this window gets that header.
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['http://127.0.0.1:11470/*'] }, ({ requestHeaders }, callback) => {
        const headers = { ...requestHeaders };
        if (headers.Origin) headers.Origin = 'https://app.strem.io';
        callback({ requestHeaders: headers });
    });
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
        callback(['fullscreen', 'clipboard-sanitized-write'].includes(permission) && new URL(contents.getURL()).origin === UI_ORIGIN);
    });
};

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (!window) return createWindow();
        if (window.isMinimized()) window.restore();
        window.focus();
    });
    app.on('activate', () => { if (!window && app.isReady()) createWindow(); });
    app.on('window-all-closed', () => app.quit());
    app.on('before-quit', () => {
        quitting = true;
        server?.kill();
    });
    app.whenReady().then(async () => {
        Menu.setApplicationMenu(Menu.buildFromTemplate([
            ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
            { role: 'editMenu' },
            { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
            { role: 'windowMenu' },
            { role: 'help', submenu: [{ label: 'Güncellemeleri denetle…', click: () => updater.check(true) }] },
        ]));
        setupSession();
        try {
            await serveUi();
        } catch (error) {
            dialog.showErrorBox('Ikili', `Port ${UI_PORT}: ${error.message}`);
            return app.quit();
        }
        keepServer();
        createWindow();
        updater.start(() => window);
    });
}
