// Updates the app from this repository's GitHub releases. The app has no Apple certificate, so
// Electron's own autoUpdater cannot be used: this downloads the new Ikili.app, asks first, then
// swaps it in after the app quits and opens it again.
const { app, dialog, net, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPO = 'ersincebi/stremio-web';
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const PAGE = `https://github.com/${REPO}/releases/latest`;
const ASSET = /^Ikili-.*-arm64\.zip$/;
const EVERY = 6 * 60 * 60 * 1000;
const APPLICATIONS = ['/Applications', path.join(require('os').homedir(), 'Applications')];

let busy = false;
let getWindow = () => null;

const newer = (a, b) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
};

const ask = (options) => {
    const window = getWindow();
    return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);
};

const latestRelease = async () => {
    const response = await net.fetch(LATEST, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Ikili-updater' } });
    if (response.status === 404) return null; // no release yet
    if (!response.ok) throw new Error(`GitHub ${response.status}`);
    const release = await response.json();
    const asset = (release.assets || []).find((item) => ASSET.test(item.name));
    const version = String(release.tag_name || '').replace(/^v/, '');
    if (!asset || !/^\d+\.\d+\.\d+$/.test(version)) return null;
    return { version, notes: release.body || '', asset };
};

const run = (file, args) => new Promise((resolve, reject) => {
    execFile(file, args, (error) => error ? reject(error) : resolve());
});

const download = async (asset, target) => {
    const response = await net.fetch(asset.browser_download_url, { headers: { 'user-agent': 'Ikili-updater' } });
    if (!response.ok || !response.body) throw new Error(`İndirme ${response.status}`);
    const hash = crypto.createHash('sha256');
    const body = Readable.fromWeb(response.body);
    body.on('data', (chunk) => hash.update(chunk));
    await pipeline(body, fs.createWriteStream(target));
    // GitHub publishes a sha256 for every release file; refuse a download that does not match it
    const expected = String(asset.digest || '').replace(/^sha256:/, '');
    if (expected && hash.digest('hex') !== expected) throw new Error('İndirilen dosya doğrulanamadı');
};

// Where the new app goes. Normally over the running one. When that cannot be written (opened from the
// disk image, from Downloads where macOS runs it from a read-only copy, or a folder without access),
// it goes into Applications, or ~/Applications, and opens from there.
const target = () => {
    const appPath = path.resolve(process.execPath, '..', '..', '..');
    if (!app.isPackaged || !appPath.endsWith('.app')) throw new Error('Uygulama paketlenmiş değil');
    const writable = (dir) => {
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.accessSync(dir, fs.constants.W_OK);
            return true;
        } catch {
            return false;
        }
    };
    const stays = !appPath.startsWith('/Volumes/') && !appPath.includes('/AppTranslocation/') && writable(path.dirname(appPath));
    if (stays) return { appPath, destination: appPath, moved: false };
    const dir = APPLICATIONS.find(writable);
    if (!dir) throw new Error('Uygulamalar klasörüne yazılamıyor');
    return { appPath, destination: path.join(dir, 'Ikili.app'), moved: true };
};

const install = async (release, { destination }) => {
    const parent = path.dirname(destination);

    // next to the old app, so the final swap is a rename on the same disk
    const work = path.join(parent, '.Ikili-update');
    fs.rmSync(work, { recursive: true, force: true });
    fs.mkdirSync(work);
    try {
        const zip = path.join(work, 'update.zip');
        await download(release.asset, zip);
        await run('/usr/bin/ditto', ['-x', '-k', zip, path.join(work, 'new')]);
        const next = path.join(work, 'new', 'Ikili.app');
        const plist = fs.readFileSync(path.join(next, 'Contents', 'Info.plist'), 'utf8');
        if (!plist.includes('local.ikili.app')) throw new Error('Beklenen uygulama değil');
        if (!plist.includes(`<string>${release.version}</string>`)) throw new Error('Sürüm numarası uyuşmuyor');

        const script = path.join(work, 'swap.sh');
        fs.writeFileSync(script, [
            '#!/bin/sh',
            'while kill -0 "$1" 2>/dev/null; do sleep 0.5; done',
            'rm -rf "$2.old"',
            '[ -e "$2" ] && mv "$2" "$2.old"',
            'if mv "$3" "$2"; then xattr -cr "$2"; rm -rf "$2.old"; elif [ -e "$2.old" ]; then mv "$2.old" "$2"; fi',
            'rm -rf "$4"',
            'open "$2"',
            '',
        ].join('\n'), { mode: 0o700 });
        spawn('/bin/sh', [script, String(process.pid), destination, next, work], { detached: true, stdio: 'ignore' }).unref();
    } catch (error) {
        fs.rmSync(work, { recursive: true, force: true });
        throw error;
    }
    app.quit();
};

// manual: the person asked, so say so when nothing is new or the check fails
const check = async (manual = false) => {
    if (busy) return;
    if (process.platform !== 'darwin') {
        if (manual) await ask({ type: 'info', message: 'Windows sürümünde otomatik güncelleme yok', detail: 'Yeni sürümü GitHub sürümler sayfasından indir.' });
        return;
    }
    busy = true;
    let accepted = false; // a failed install is always reported, a failed background check is not
    try {
        const release = await latestRelease();
        if (!release || !newer(release.version, app.getVersion())) {
            if (manual) await ask({ type: 'info', message: 'Ikili güncel', detail: `Sürüm ${app.getVersion()} en yenisi.` });
            return;
        }
        const place = target();
        const notes = release.notes.trim().slice(0, 600);
        const { response } = await ask({
            type: 'info',
            message: `Ikili ${release.version} hazır`,
            detail: `Şu an ${app.getVersion()} kullanıyorsun. Güncellersen uygulama kapanıp yeni sürümle açılır.${place.moved ? `\n\nBulunduğu yer yazılamadığı için ${path.dirname(place.destination)} içine kurulacak.` : ''}${notes ? `\n\n${notes}` : ''}`,
            buttons: ['Güncelle', 'Sonra'],
            defaultId: 0,
            cancelId: 1,
        });
        if (response !== 0) return;
        accepted = true;
        await install(release, place);
    } catch (error) {
        console.error('Update', error);
        if (manual || accepted) {
            const { response } = await ask({
                type: 'error',
                message: 'Güncelleme yapılamadı',
                detail: `${error.message}\n\nYeni sürümü elle indirebilirsin.`,
                buttons: ['Sayfayı aç', 'Kapat'],
                cancelId: 1,
            });
            if (response === 0) shell.openExternal(PAGE);
        }
    } finally {
        busy = false;
    }
};

const start = (windowGetter) => {
    getWindow = windowGetter;
    if (!app.isPackaged || process.platform !== 'darwin') return;
    setTimeout(() => check(false), 15000);
    setInterval(() => check(false), EVERY).unref();
};

module.exports = { start, check };
