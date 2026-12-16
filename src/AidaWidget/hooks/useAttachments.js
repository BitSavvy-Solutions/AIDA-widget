/* src/AidaWidget/hooks/useAttachments.js */
import { useState, useCallback } from 'react';
import { SCRAPE_URL } from '../utils/apiConfig';
import { MAX_PDF_BYTES, isImageFile, isPdfFile, isKnownTextFile } from '../utils/fileUtils';
import { parseGitHubUrl, fetchGitHubFiles } from '../utils/githubFetcher';
import { tApp } from '../i18n/tApp';

// ===== URL history (localStorage, read by the AttachmentModal picker) =====
const URL_HISTORY_KEY = 'aida-url-history';
const URL_HISTORY_LIMIT = 20;

export const getUrlHistory = () => {
    try {
        const saved = JSON.parse(localStorage.getItem(URL_HISTORY_KEY));
        return Array.isArray(saved) ? saved : [];
    } catch { return []; }
};

const addUrlToHistory = (url) => {
    try {
        const next = [url, ...getUrlHistory().filter((u) => u !== url)].slice(0, URL_HISTORY_LIMIT);
        localStorage.setItem(URL_HISTORY_KEY, JSON.stringify(next));
    } catch { /* ignore */ }
};

export const removeUrlFromHistory = (url) => {
    try {
        localStorage.setItem(URL_HISTORY_KEY, JSON.stringify(getUrlHistory().filter((u) => u !== url)));
    } catch { /* ignore */ }
};

export const clearUrlHistory = () => {
    try { localStorage.removeItem(URL_HISTORY_KEY); } catch { /* ignore */ }
};

// Extension-less repo files that are still useful as text context.
const GITHUB_TEXT_NAMES = new Set([
    'license', 'licence', 'readme', 'changelog', 'dockerfile', 'makefile',
    'procfile', '.gitignore', '.gitattributes', '.editorconfig', '.npmrc',
]);
const isAttachableText = (file) =>
    isKnownTextFile(file) || GITHUB_TEXT_NAMES.has((file.name || '').toLowerCase());

/**
 * Hook to manage all types of attachments (images, text files, URLs)
 * @returns {object} Attachment state and handlers
 */
export const useAttachments = () => {
    const [attachments, setAttachments] = useState([]);
    const [isAttachmentModalOpen, setIsAttachmentModalOpen] = useState(false);

    const readAsDataURL = (file) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    const readAsText = (file) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(file);
    });

    const estimateBytes = (dataUrl) => {
        const base64 = String(dataUrl || '').split(',')[1] || '';
        return Math.ceil(base64.length * 0.75);
    };

    const compressDataURL = async (dataUrl, { maxDim = 1280, quality = 0.85, minQuality = 0.5, targetMaxBytes = 3 * 1024 * 1024 } = {}) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = dataUrl;
        });

        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        let q = quality;
        let out = canvas.toDataURL('image/jpeg', q);
        while (estimateBytes(out) > targetMaxBytes && q > minQuality) {
            q = Math.max(minQuality, q - 0.1);
            out = canvas.toDataURL('image/jpeg', q);
        }
        return out;
    };

    const addImageAttachments = useCallback(async (files) => {
        if (!files || files.length === 0) return;

        try {
            const results = [];
            for (const file of Array.from(files)) {
                const original = await readAsDataURL(file);
                const shouldCompress = file.size > 1 * 1024 * 1024 || !file.type.includes('jpeg');
                const processed = shouldCompress ? await compressDataURL(original) : original;

                const bytes = estimateBytes(processed);
                if (bytes > 5 * 1024 * 1024) {
                    alert(`Image "${file.name}" is too large after compression.`);
                    continue;
                }
                results.push({
                    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'image',
                    src: processed,
                    name: file.name,
                    size: bytes
                });
            }

            if (results.length > 0) {
                // No model auto-switching here anymore: the send flow checks
                // attachments against the selected model's capabilities and
                // asks the user how to resolve any mismatch.
                setAttachments(prev => [...prev, ...results]);
            }
        } catch (e) {
            console.error('Failed to process image(s)', e);
        }
    }, []);

    const addPdfAttachments = useCallback(async (files) => {
        if (!files || files.length === 0) return;

        try {
            const results = [];
            for (const file of Array.from(files)) {
                if (file.size > MAX_PDF_BYTES) {
                    alert(`PDF "${file.name}" exceeds the 20 MB limit.`);
                    continue;
                }
                const dataUrl = await readAsDataURL(file);
                results.push({
                    id: `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'pdf',
                    src: dataUrl,
                    name: file.name,
                    size: file.size
                });
            }

            if (results.length > 0) {
                setAttachments(prev => [...prev, ...results]);
            }
        } catch (e) {
            console.error('Failed to process PDF(s)', e);
            alert(tApp('AIDA', 'attachments.processFailed'));
        }
    }, []);

    const addTextAttachment = useCallback(async (file) => {
        try {
            const content = await readAsText(file);
            const newAttachment = {
                id: `text-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                type: 'text',
                content,
                name: file.name,
                size: file.size
            };
            setAttachments(prev => [...prev, newAttachment]);
        } catch (e) {
            console.error('Failed to read text file', e);
            alert(tApp('AIDA', 'attachments.readTextFailed'));
        }
    }, []);

    // Accepts an array of `{ file, path }` objects (folder uploads and
    // GitHub fetches both use this shape so repo-relative paths survive).
    const addFolderAttachments = useCallback(async (filesWithPaths) => {
        if (!filesWithPaths || filesWithPaths.length === 0) return;

        try {
            const promises = filesWithPaths.map(async (item) => {
                try {
                    const content = await readAsText(item.file);
                    return {
                        id: `text-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        type: 'text',
                        content,
                        name: item.path,
                        size: item.file.size,
                    };
                } catch (readError) {
                    console.warn(`Could not read file: ${item.path}`, readError);
                    return null;
                }
            });

            const newAttachments = (await Promise.all(promises)).filter(Boolean);

            if (newAttachments.length > 0) {
                setAttachments(prev => [...prev, ...newAttachments]);
            }
            if (newAttachments.length === 0 && filesWithPaths.length > 0) {
                alert(tApp('AIDA', 'attachments.noSupportedText'));
            }
        } catch (error) {
            console.error('Failed to process folder', error);
            alert(tApp('AIDA', 'attachments.folderError'));
        }
    }, []);

    // Fetches a public GitHub directory/file entirely client-side and routes
    // the results through the existing attachment handlers.
    const addGitHubFiles = useCallback(async (target, url) => {
        const tempId = `github-${Date.now()}`;
        setAttachments(prev => [...prev, { id: tempId, type: 'url', url, name: url, status: 'scraping' }]);
        const patch = (fields) => setAttachments(prev => prev.map(att => (att.id === tempId ? { ...att, ...fields } : att)));
        try {
            const { files } = await fetchGitHubFiles(target, { onProgress: (statusText) => patch({ statusText }) });
            if (!files.length) throw new Error('No usable files found at that GitHub URL.');

            const text = [], images = [], pdfs = [];
            for (const item of files) {
                if (isImageFile(item.file)) images.push(item.file);
                else if (isPdfFile(item.file)) pdfs.push(item.file);
                else if (isAttachableText(item.file)) text.push(item);
            }
            if (!text.length && !images.length && !pdfs.length) {
                throw new Error('Only binary files found at that URL; nothing could be attached.');
            }

            // The per-file attachments now carry the content; drop the placeholder.
            setAttachments(prev => prev.filter(att => att.id !== tempId));
            addUrlToHistory(url);
            if (text.length) await addFolderAttachments(text);
            if (images.length) await addImageAttachments(images);
            if (pdfs.length) await addPdfAttachments(pdfs);
        } catch (error) {
            console.error('Failed to fetch GitHub files:', error);
            patch({ status: 'error', error: error.message || 'Could not fetch from GitHub.' });
        }
    }, [addFolderAttachments, addImageAttachments, addPdfAttachments]);

    const addUrlAttachment = useCallback(async (url) => {
        const trimmedUrl = url.trim();
        if (!trimmedUrl) return;

        // Public GitHub directories/files are fetched entirely client-side.
        const githubTarget = parseGitHubUrl(trimmedUrl);
        if (githubTarget) {
            await addGitHubFiles(githubTarget, trimmedUrl);
            return;
        }

        try {
            new URL(trimmedUrl);
        } catch {
            alert(tApp('AIDA', 'attachments.invalidUrl'));
            return;
        }

        const tempId = `scrape-${Date.now()}`;
        const placeholder = {
            id: tempId,
            type: 'url',
            url: trimmedUrl,
            name: trimmedUrl,
            status: 'scraping',
        };
        setAttachments(prev => [...prev, placeholder]);

        try {
            const response = await fetch(SCRAPE_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: trimmedUrl, include_metadata: false }),
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `HTTP error ${response.status}`);
            }

            const responseBody = await response.json();
            let actualData;

            if (responseBody && typeof responseBody._HttpResponse__body === 'string') {
                try {
                    actualData = JSON.parse(responseBody._HttpResponse__body);
                } catch (e) {
                    throw new Error("Failed to parse nested JSON from response body.");
                }
            } else {
                actualData = responseBody;
            }

            const markdownContent = actualData.content || '';

            const finalAttachment = {
                id: tempId,
                type: 'text',
                content: markdownContent,
                name: trimmedUrl,
                size: new Blob([markdownContent]).size,
                status: 'success',
            };

            setAttachments(prev => prev.map(att => att.id === tempId ? finalAttachment : att));
            addUrlToHistory(trimmedUrl);

        } catch (error) {
            console.error('Failed to scrape URL:', error);
            const errorAttachment = {
                ...placeholder,
                status: 'error',
                error: error.message || 'Scraping failed',
            };
            setAttachments(prev => prev.map(att => att.id === tempId ? errorAttachment : att));
        }
    }, [addGitHubFiles]);

    const addContextAttachment = useCallback((content, name = 'Page Context.md') => {
        try {
            const stringContent = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
            const newAttachment = {
                id: `context-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                type: 'text',
                content: stringContent,
                name: name,
                size: new Blob([stringContent]).size
            };
            setAttachments(prev => [...prev, newAttachment]);
        } catch (e) {
            console.error('Failed to add context attachment', e);
        }
    }, []);

    const removeAttachment = useCallback((id) => {
        setAttachments(prev => prev.filter(att => att.id !== id));
    }, []);

    const clearAttachments = useCallback(() => {
        setAttachments([]);
    }, []);

    const openModal = useCallback(() => setIsAttachmentModalOpen(true), []);
    const closeModal = useCallback(() => setIsAttachmentModalOpen(false), []);

    return {
        attachments,
        setAttachments,
        addImageAttachments,
        addPdfAttachments,
        addTextAttachment,
        addFolderAttachments,
        addUrlAttachment,
        removeAttachment,
        clearAttachments,
        addContextAttachment,
        isAttachmentModalOpen,
        openModal,
        closeModal
    };
};