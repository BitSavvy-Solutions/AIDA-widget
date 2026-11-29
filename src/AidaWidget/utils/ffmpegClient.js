/* src/AidaWidget/utils/ffmpegClient.js */
// Uses the @ffmpeg/ffmpeg 0.11 API (createFFmpeg / run / FS), the same
// combination proven to work in the Vue application. 0.11 loads the core
// via importScripts from a plain URL inside a classic worker, which avoids
// all the 0.12 module-worker / blob-URL pitfalls.
import { createFFmpeg, fetchFile } from '@ffmpeg/ffmpeg';

// Single-threaded core: runs without SharedArrayBuffer, so no COOP/COEP
// headers are needed on host pages we don't control. If you ever want the
// multithreaded core, switch to
// https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.11.0/dist/ffmpeg-core.js
// and require cross-origin isolation on the host page.
const CORE_PATH = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.11.0/dist/ffmpeg-core.js';
// How long the WASM instance stays in memory after the last job finishes.
// Loading requires a multi-MB download, so keep it briefly in case the user
// drops another video. Set to 0 to release it immediately after each batch.
const UNLOAD_GRACE_MS = 60_000;

let instance = null;
let loadingPromise = null;
let activeJob = null;
let pendingJobs = 0;
let unloadTimer = null;
let queue = Promise.resolve();

const clearUnloadTimer = () => {
    if (unloadTimer) { clearTimeout(unloadTimer); unloadTimer = null; }
};

const terminate = () => {
    clearUnloadTimer();
    if (instance) {
        try { instance.exit(); } catch { /* already gone */ }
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
            const ffmpeg = createFFmpeg({
                log: true,
                corePath: CORE_PATH,
                // 0.11 logs through setLogger; route messages to the console
                // with a prefix so a stalled load is diagnosable.
                logger: ({ message }) => console.debug('[ffmpeg]', message),
            });
            await ffmpeg.load();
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

    // 0.11 has one global progress callback per instance. Jobs are
    // serialized on the queue, so the active job owns the callback.
    activeJob = { onProgress };
    ffmpeg.setProgress(({ ratio }) => {
        if (activeJob?.onProgress && typeof ratio === 'number' && Number.isFinite(ratio)) {
            activeJob.onProgress(Math.max(0, Math.min(100, Math.round(ratio * 100))));
        }
    });

    // Aborting the job that is currently executing must kill the WASM
    // runtime; 0.11 has no per-run cancellation. Aborting a job that is
    // still queued is handled by the signal checks when its turn comes.
    const onAbort = () => {
        if (activeJob && signal === activeJob.signal) terminate();
    };
    signal?.addEventListener('abort', onAbort);

    try {
        ffmpeg.FS('writeFile', inputName, await fetchFile(file));

        // 16 kHz mono mp3: plenty for speech transcription, encodes quickly,
        // and keeps the upload to the transcription endpoint small.
        await ffmpeg.run('-i', inputName, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', outputName);

        const data = ffmpeg.FS('readFile', outputName);
        const baseName = (file.name || 'recording').replace(/\.[^.]+$/, '');
        return { blob: new Blob([data.buffer], { type: 'audio/mpeg' }), name: `${baseName}.mp3` };
    } catch (err) {
        // A terminated runtime rejects with a generic error; normalize it so
        // callers see a clean AbortError.
        if (!instance) throw new DOMException('Aborted', 'AbortError');
        console.error('[ffmpeg] Conversion failed:', err);
        throw err;
    } finally {
        activeJob = null;
        signal?.removeEventListener('abort', onAbort);
        try { ffmpeg.FS('unlink', inputName); } catch { /* ignore */ }
        try { ffmpeg.FS('unlink', outputName); } catch { /* ignore */ }
    }
};

/**
 * Converts a video File into an mp3 Blob entirely on-device.
 * Jobs are serialized onto a single FFmpeg instance. Resolves with
 * { blob, name }. Rejects with AbortError when cancelled.
 */
export const convertVideoToAudio = (job) => {
    clearUnloadTimer();
    pendingJobs += 1;

    const attempt = () => runJob({ ...job, signal: job.signal });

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