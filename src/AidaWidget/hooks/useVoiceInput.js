/* src/AidaWidget/hooks/useVoiceInput.js */
import { useState, useRef, useCallback, useEffect } from 'react';
import { convertToAudio, unloadFfmpeg } from '../utils/ffmpegClient';
import { isServerSupportedAudio } from '../utils/fileUtils';

const MAX_RECORDING_SECONDS = 600;
const WARNING_THRESHOLD_SECONDS = 540;

// Videos above this size are warned about instead of blocked: converting
// hundreds of megabytes of video in the browser can destabilize the tab,
// but the user may still want to try. If the converter runs out of memory,
// the failure surfaces as an error pill on the capsule rather than a hang.
// Audio files are never gated: they either upload directly or convert the
// same way, and the user decides.
export const LARGE_MEDIA_BYTES = 250 * 1024 * 1024;

/**
 * Gate for oversized video files. Returns true when processing may continue:
 * the file is under the threshold, the caller already surfaced a warning
 * (sizeWarningAcknowledged), or the user accepts the stability risk.
 */
const shouldProcessLargeVideo = (file, { sizeWarningAcknowledged = false } = {}) => (
    file.size <= LARGE_MEDIA_BYTES ||
    sizeWarningAcknowledged ||
    window.confirm(
        `"${file.name}" is ${Math.round(file.size / (1024 * 1024))} MB. Converting a video this large runs entirely in this browser tab and can destabilize or crash it. Continue anyway?`
    )
);

// Transcribes (or translates) an audio blob fully on-device via the Prompt API.
// The blob is decoded to an AudioBuffer, which is the accepted audio value type.
const transcribeWithChromeAI = async (audioBlob, mode, signal) => {
    if (!('LanguageModel' in window)) {
        throw new Error('Browser Local AI is not available in this browser.');
    }

    const arrayBuffer = await audioBlob.arrayBuffer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioCtx();
    let audioBuffer;
    try {
        audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    } finally {
        try { audioCtx.close(); } catch { /* ignore */ }
    }

    const session = await LanguageModel.create({
        expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'audio' }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
        signal,
    });

    try {
        const instruction = mode === 'translate'
            ? 'Translate the speech in this audio into English. Return only the translated text, with no commentary.'
            : 'Transcribe the speech in this audio exactly as spoken. Return only the transcription, with no commentary or timestamps.';

        const result = await session.prompt([{
            role: 'user',
            content: [
                { type: 'text', value: instruction },
                { type: 'audio', value: audioBuffer },
            ],
        }], { signal });

        return String(result || '').trim();
    } finally {
        try { session.destroy(); } catch { /* ignore */ }
    }
};

const removeCapsuleSpan = (id) => {
    document.getElementById(`capsule-${id}`)?.remove();
};

const probeAudioDuration = (url) => new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0);
    audio.onerror = () => done(0);
    setTimeout(() => done(0), 3000);
    audio.src = url;
});

export const useVoiceInput = ({ transcriptionUrl, selectedAudioModel }) => {
    const [isRecording, setIsRecording] = useState(false);
    const [elapsedTime, setElapsedTime] = useState(0);
    const [recordings, setRecordings] = useState([]);
    const [isNearingTimeLimit, setIsNearingTimeLimit] = useState(false);

    const mediaRecorderRef = useRef(null);
    const streamRef = useRef(null);
    const audioChunksRef = useRef([]);
    const timerIntervalRef = useRef(null);
    const autoStopTimerRef = useRef(null);
    const elapsedTimeRef = useRef(0);
    const abortControllersRef = useRef({});
    const mediaAbortControllersRef = useRef({});

    const transcribeAudioBlob = useCallback(async (id, audioBlob, fileName = 'recording.webm') => {
        if (audioBlob.size === 0) return;

        setRecordings(prev => prev.map(r => r.id === id ? { ...r, isTranscribing: true, error: null } : r));

        // On-device path: Browser Local AI (Chrome Prompt API)
        if (selectedAudioModel?.startsWith('chrome:')) {
            const mode = selectedAudioModel.includes('|')
                ? selectedAudioModel.split('|')[1]
                : 'transcribe';

            const abortController = new AbortController();
            abortControllersRef.current[id] = abortController;

            try {
                const text = await transcribeWithChromeAI(audioBlob, mode, abortController.signal);
                setRecordings(prev => prev.map(r => r.id === id ? { ...r, transcription: text, isTranscribing: false } : r));
            } catch (error) {
                if (error?.name === 'AbortError') {
                    console.info('Local transcription was cancelled by the user.');
                } else {
                    console.error('Local transcription error:', error);
                    setRecordings(prev => prev.map(r => r.id === id ? { ...r, error: error.message || 'Local transcription failed.', isTranscribing: false } : r));
                }
            } finally {
                delete abortControllersRef.current[id];
            }
            return;
        }

        // Backend path: Whisper / Saaras via the transcription endpoint
        const formData = new FormData();
        formData.append('audio_file', audioBlob, fileName);

        if (selectedAudioModel) {
            if (selectedAudioModel.includes('|')) {
                const [modelName, mode] = selectedAudioModel.split('|');
                formData.append('model', modelName);
                formData.append('mode', mode);
            } else {
                formData.append('model', selectedAudioModel);
                formData.append('mode', 'transcribe');
            }
        }

        const abortController = new AbortController();
        abortControllersRef.current[id] = abortController;

        try {
            const response = await fetch(transcriptionUrl, {
                method: 'POST',
                body: formData,
                signal: abortController.signal
            });
            if (!response.ok) throw new Error(`Transcription failed: ${response.statusText}`);

            const result = await response.json();
            const data = typeof result._HttpResponse__body === 'string'
                ? JSON.parse(result._HttpResponse__body)
                : result;

            const transcriptionText = data?.text || data?.transcription?.text || '';

            setRecordings(prev => prev.map(r => r.id === id ? { ...r, transcription: transcriptionText, isTranscribing: false } : r));
        } catch (error) {
            if (error.name === 'AbortError') {
                console.info("Transcription was cancelled by the user.");
            } else {
                console.error('Transcription error:', error);
                setRecordings(prev => prev.map(r => r.id === id ? { ...r, error: error.message || "Transcription failed.", isTranscribing: false } : r));
            }
        } finally {
            delete abortControllersRef.current[id];
        }
    }, [transcriptionUrl, selectedAudioModel]);

    // Shared conversion pipeline for any dropped media file (video or
    // unsupported audio). Converts to 16 kHz mono mp3 on-device, then swaps
    // the conversion pill for a regular audio pill and transcribes.
    const startMediaConversion = useCallback(async (id, file) => {
        const controller = new AbortController();
        mediaAbortControllersRef.current[id] = controller;

        const patch = (fields) => setRecordings(prev =>
            prev.map(r => (r.id === id ? { ...r, ...fields } : r)));

        try {
            const { blob, name } = await convertToAudio({
                file,
                signal: controller.signal,
                onFfmpegLoaded: () => patch({ ffmpegLoaded: true, conversionStatus: 'converting' }),
                onProgress: (pct) => patch({ conversionProgress: pct }),
            });

            if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            if (blob.size === 0) throw new Error('No audio track found in this file.');

            // Swap the conversion pill for a regular audio pill, in place.
            const audioId = `rec-${Date.now()}`;
            const audioUrl = URL.createObjectURL(blob);
            const duration = await probeAudioDuration(audioUrl);

            // Reuse the capsule span the pill already lives in, so the audio
            // pill appears exactly where the previous pill was.
            const span = document.getElementById(`capsule-${id}`);
            if (span) span.id = `capsule-${audioId}`;

            setRecordings(prev => [
                ...prev.filter(r => r.id !== id),
                { id: audioId, blob, url: audioUrl, name, duration, transcription: '', isTranscribing: false, error: null },
            ]);

            // From here the existing audio pipeline takes over unchanged:
            // capsule portal, transcription, text insertion, auto-send timer.
            transcribeAudioBlob(audioId, blob, name);
        } catch (err) {
            if (err?.name === 'AbortError') {
                setRecordings(prev => prev.filter(r => r.id !== id));
                removeCapsuleSpan(id);
            } else {
                patch({ conversionStatus: 'error', error: err?.message || 'Conversion failed.' });
            }
        } finally {
            delete mediaAbortControllersRef.current[id];
        }
    }, [transcribeAudioBlob]);

    const addVideoFile = useCallback((file, options = {}) => {
        // Only videos carry the large-file warning; audio is never gated.
        if (!shouldProcessLargeVideo(file, options)) return;

        const id = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setRecordings(prev => [...prev, {
            id,
            type: 'video',
            blob: file,
            url: null,
            name: file.name,
            duration: null,
            transcription: '',
            isTranscribing: false,
            error: null,
            conversionStatus: 'loading-ffmpeg',
            conversionProgress: 0,
            ffmpegLoaded: false,
        }]);
        startMediaConversion(id, file);
    }, [startMediaConversion]);

    /**
     * Dropped audio file. Server-supported formats behave exactly like a
     * microphone recording: pill in the input, straight to transcription.
     * Anything else is converted to mp3 on-device first, reusing the video
     * conversion pipeline (the confirm dialog in AidaWidget gates the
     * one-time FFmpeg download). No size checks: audio of any size is
     * processed as-is.
     */
    const addAudioFile = useCallback((file) => {
        if (isServerSupportedAudio(file)) {
            const id = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const url = URL.createObjectURL(file);
            probeAudioDuration(url).then((duration) => {
                setRecordings(prev => [...prev, {
                    id,
                    blob: file,
                    url,
                    name: file.name,
                    duration,
                    transcription: '',
                    isTranscribing: false,
                    error: null,
                }]);
                transcribeAudioBlob(id, file, file.name);
            });
            return;
        }

        const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setRecordings(prev => [...prev, {
            id,
            type: 'audio',
            blob: file,
            url: null,
            name: file.name,
            duration: null,
            transcription: '',
            isTranscribing: false,
            error: null,
            conversionStatus: 'loading-ffmpeg',
            conversionProgress: 0,
            ffmpegLoaded: false,
        }]);
        startMediaConversion(id, file);
    }, [startMediaConversion, transcribeAudioBlob]);

    const removeMediaRecording = useCallback((id) => {
        mediaAbortControllersRef.current[id]?.abort();
        setRecordings(prev => prev.filter(r => r.id !== id));
        removeCapsuleSpan(id);
    }, []);

    const retryMediaConversion = useCallback((id) => {
        setRecordings(prev => prev.map(r => (r.id === id && r.conversionStatus)
            ? { ...r, conversionStatus: 'loading-ffmpeg', conversionProgress: 0, ffmpegLoaded: false, error: null }
            : r));
        const rec = recordings.find(r => r.id === id);
        if (rec?.conversionStatus) startMediaConversion(id, rec.blob);
    }, [recordings, startMediaConversion]);

    const stopRecording = useCallback(() => {
        if (mediaRecorderRef.current?.state === "recording") {
            mediaRecorderRef.current.stop();
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => track.stop());
            streamRef.current = null;
        }
        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        if (autoStopTimerRef.current) {
            clearTimeout(autoStopTimerRef.current);
            autoStopTimerRef.current = null;
        }
        setIsRecording(false);
    }, []);

    const startRecording = useCallback(async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;

            const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
            mediaRecorderRef.current = recorder;
            audioChunksRef.current = [];

            recorder.ondataavailable = e => {
                if (e.data.size > 0) audioChunksRef.current.push(e.data);
            };
            recorder.onstart = () => {
                setIsRecording(true);
                elapsedTimeRef.current = 0;
                setElapsedTime(0);
                setIsNearingTimeLimit(false);
                timerIntervalRef.current = setInterval(() => {
                    elapsedTimeRef.current += 1;
                    setElapsedTime(elapsedTimeRef.current);
                }, 1000);

                autoStopTimerRef.current = setTimeout(() => {
                    console.log("Recording time limit reached. Stopping automatically.");
                    stopRecording();
                }, MAX_RECORDING_SECONDS * 1000);
            };
            recorder.onstop = () => {
                const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                const url = URL.createObjectURL(blob);
                const id = `rec-${Date.now()}`;
                const duration = elapsedTimeRef.current;
                const newRecording = { id, blob, url, duration, transcription: '', isTranscribing: false, error: null };
                setRecordings(prev => [...prev, newRecording]);
                transcribeAudioBlob(id, blob);
            };
            recorder.start();
        } catch (err) {
            console.error("Microphone access error:", err);
            alert("Could not access the microphone. Please check your browser permissions.");
        }
    }, [transcribeAudioBlob, stopRecording]);

    const cancelTranscription = useCallback((id) => {
        if (abortControllersRef.current[id]) {
            abortControllersRef.current[id].abort();
        }
    }, []);

    const retryTranscription = useCallback((id) => {
        const rec = recordings.find(r => r.id === id);
        if (rec) transcribeAudioBlob(id, rec.blob, rec.name);
    }, [recordings, transcribeAudioBlob]);

    const removeRecording = useCallback((id) => {
        cancelTranscription(id);
        setRecordings(prev => prev.filter(r => r.id !== id));
        const el = document.getElementById(`capsule-${id}`);
        if (el) el.remove();
    }, [cancelTranscription]);

    useEffect(() => {
        if (isRecording && elapsedTime >= WARNING_THRESHOLD_SECONDS) {
            if (!isNearingTimeLimit) setIsNearingTimeLimit(true);
        } else if (isNearingTimeLimit) {
            setIsNearingTimeLimit(false);
        }
    }, [elapsedTime, isRecording, isNearingTimeLimit]);

    useEffect(() => () => {
        if(timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        if(autoStopTimerRef.current) clearTimeout(autoStopTimerRef.current);
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => track.stop());
        }
        Object.values(abortControllersRef.current).forEach(c => c.abort());
        Object.values(mediaAbortControllersRef.current).forEach(c => c.abort());
        unloadFfmpeg();
    }, []);

    const isConvertingMedia = recordings.some(r =>
        r.conversionStatus === 'loading-ffmpeg' || r.conversionStatus === 'converting');

    return {
        isRecording,
        elapsedTime,
        recordings,
        startRecording,
        stopRecording,
        cancelTranscription,
        retryTranscription,
        removeRecording,
        isNearingTimeLimit,
        addVideoFile,
        addAudioFile,
        removeMediaRecording,
        retryMediaConversion,
        isConvertingMedia,
    };
};