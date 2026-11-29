/* src/AidaWidget/utils/ffmpegClient.js */
// Loads the UMD builds of @ffmpeg/ffmpeg 0.12 from the CDN via a script
// tag, exactly as the library's own CDN documentation prescribes. This
// combination is deliberately chosen:
//   - UMD worker chunk is self-contained, so a blob URL works, and it runs
//     as a classic worker where importScripts exists (no module-worker
//     mismatch, no bundler worker pipeline involvement).
//   - @ffmpeg/core@0.12.6 UMD is the single-threaded build, so no
//     SharedArrayBuffer and no COOP/COEP headers are needed on host pages
//     we do not control.

// Pinned CDN builds. The worker chunk name (814.ffmpeg.js) is specific to
// @ffmpeg/ffmpeg 0.12.10; keep versions in sync if you bump them.
const FFMPEG_UMD_URL = 'https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js';
const WORKER_URL = 'https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/umd/814.ffmpeg.js';
const CORE_BASE = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
// How long the WASM instance stays in memory after the last job finishes.
// Loading requires a multi-MB download, so keep it briefly in case the user
// drops another video. Set to 0 to release it immediately after each batch.
const UNLOAD_GRACE_MS = 60_000;

let instance = null;
let loadingPromise = null;
let activeJobSignal = null;
let pendingJobs = 0;
let unloadTimer = null;
let queue = Promise.resolve();

const loadScript = (src) => new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
        if (window.FFmpegWASM) resolve();
        return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
});

// Minimal local equivalent of @ffmpeg/util's toBlobURL: fetches a CDN asset
// and re-serves it from a blob URL so the worker never makes cross-origin
// requests itself.
const toBlobURL = async (url, mimeType) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch ${url} (HTTP ${response.status})`);
    const buffer = await response.arrayBuffer();
    return URL.createObjectURL(new Blob([buffer], { type: mimeType }));
};

const clearUnloadTimer = () => {
    if (unloadTimer) { clearTimeout(unloadTimer); unloadTimer = null; }
};

const terminate = () => {
    clearUnloadTimer();
    if (instance) {
        try { instance.terminate(); } catch { /* worker already gone */ }
        instance = null;
        loadingPromise = null;
    }
};

const scheduleUnload = () => {
    if (UNLOAD_GRACE_MS <= 0) { terminate(); return; }
    clearUnloadTimer();
    unloadTimer = setTimeout(terminate, UNLOAD_GRACE_MS);
};

const ensureLoaded = async () => {
    if (instance) return instance;
    if (!loadingPromise) {
        loadingPromise = (async () => {
            await loadScript(FFMPEG_UMD_URL);
            const FFmpegClass = window.FFmpegWASM?.FFmpeg;
            if (!FFmpegClass) {
                throw new Error('FFmpeg UMD script loaded but FFmpegWASM.FFmpeg is missing.');
            }

            const ffmpeg = new FFmpegClass();

            // Pipe the worker's internal log into the console so a stalled
            // load or conversion is diagnosable instead of silently hanging.
            ffmpeg.on('log', ({ message }) => console.debug('[ffmpeg]', message));

            await ffmpeg.load({
                classWorkerURL: await toBlobURL(WORKER_URL, 'text/javascript'),
                coreURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, 'text/javascript'),
                wasmURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm'),
            });
            return ffmpeg;
        })();
    }
    try {
        instance = await loadingPromise;
    } catch (err) {
        console.error('[ffmpeg] Failed to load FFmpeg WASM core:', err);
        loadingPromise = null; // allow a later retry
        throw err;
    }
    console.info('[ffmpeg] FFmpeg WASM core loaded.');
    return instance;
};

// FFmpeg probes the input container from the filename extension. A bare
// stem like "v-abc123" makes it fail with "Unable to guess format", so the
// original extension (or a fallback) must be preserved.
const getExtension = (name) => {
    const match = /\.([A-Za-z0-9]{1,5})$/.exec(name || '');
    return match ? `.${match[1].toLowerCase()}` : '.mp4';
};

const runJob = async ({ file, signal, onFfmpegLoaded, onProgress }) => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const ffmpeg = await ensureLoaded();
    onFfmpegLoaded?.();
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const stem = `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const inputName = `${stem}${getExtension(file.name)}`;
    const outputName = `${stem}.mp3`;

    const onProgressEvent = ({ progress }) => {
        if (typeof progress === 'number' && Number.isFinite(progress)) {
            onProgress?.(Math.max(0, Math.min(100, Math.round(progress * 100))));
        }
    };
    ffmpeg.on('progress', onProgressEvent);

    // Aborting the job that is currently executing must kill the worker.
    // Aborting a job that is still queued is handled by the checks above.
    const onAbort = () => { if (activeJobSignal === signal) terminate(); };
    signal?.addEventListener('abort', onAbort);

    try {
        const fileData = new Uint8Array(await file.arrayBuffer());
        await ffmpeg.writeFile(inputName, fileData);

        // 16 kHz mono mp3: plenty for speech transcription, encodes quickly,
        // and keeps the upload to the transcription endpoint small.
        const exitCode = await ffmpeg.exec([
            '-i', inputName,
            '-vn',
            '-ac', '1',
            '-ar', '16000',
            '-b:a', '48k',
            outputName,
        ]);

        // 0.12 resolves with a return code instead of throwing on failure.
        if (exitCode !== 0) {
            throw new Error(`FFmpeg exited with code ${exitCode}. The file may be corrupt or use an unsupported codec.`);
        }

        const data = await ffmpeg.readFile(outputName);
        const baseName = (file.name || 'recording').replace(/\.[^.]+$/, '');
        return { blob: new Blob([data.buffer], { type: 'audio/mpeg' }), name: `${baseName}.mp3` };
    } catch (err) {
        // A terminated worker rejects with a generic error; normalize it so
        // callers see a clean AbortError.
        if (!instance) throw new DOMException('Aborted', 'AbortError');
        console.error('[ffmpeg] Conversion failed:', err);
        throw err;
    } finally {
        signal?.removeEventListener('abort', onAbort);
        try { ffmpeg.off('progress', onProgressEvent); } catch { /* ignore */ }
        try { await ffmpeg.deleteFile(inputName); } catch { /* ignore */ }
        try { await ffmpeg.deleteFile(outputName); } catch { /* ignore */ }
    }
};

/**
 * Converts a video or audio File into an mp3 Blob entirely on-device.
 * Jobs are serialized onto a single FFmpeg instance. Resolves with
 * { blob, name }. Rejects with AbortError when cancelled.
 */
export const convertToAudio = (job) => {
    clearUnloadTimer();
    pendingJobs += 1;

    const attempt = () => {
        activeJobSignal = job.signal ?? null;
        return runJob(job).finally(() => { activeJobSignal = null; });
    };

    const result = queue.then(attempt, attempt);
    queue = result.then(() => {}, () => {});

    result
        .catch(() => {}) // bookkeeping chain must never surface unhandled rejections
        .finally(() => {
            pendingJobs -= 1;
            if (pendingJobs === 0) scheduleUnload();
        });

    return result;
};

/** Frees the WASM memory right away (also used on widget unmount). */
export const unloadFfmpeg = terminate;