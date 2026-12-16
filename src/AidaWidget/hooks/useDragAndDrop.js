/* src/AidaWidget/hooks/useDragAndDrop.js */
import { useState, useCallback, useRef } from 'react';
import {
    isImageFile,
    isPdfFile,
    isKnownTextFile,
    isVideoFile,
    isAudioFile,
} from '../utils/fileUtils';

const eventContainsFiles = (event) => {
    const dt = event?.dataTransfer;
    if (!dt?.items) return false;
    return Array.from(dt.items).some(item => item.kind === 'file');
};

/**
 * Recursively traverses a directory entry, returning a flat list of all files.
 * @param {FileSystemDirectoryEntry} entry The directory entry to read.
 * @returns {Promise<Array<{file: File, path: string}>>} A promise resolving to an array of custom file objects.
 */
const readDirectory = (entry) => {
    const directoryReader = entry.createReader();
    return new Promise((resolve, reject) => {
        const allEntries = [];
        const readEntries = () => {
            directoryReader.readEntries(async (entries) => {
                if (entries.length === 0) {
                    try {
                        const filePromises = allEntries.map((innerEntry) => {
                            if (innerEntry.isFile) {
                                return new Promise((fileResolve, fileReject) => {
                                    innerEntry.file(file => {
                                        // ✅ FIXED: Create a wrapper object instead of modifying the File prototype.
                                        const fileWithPath = {
                                            file: file,
                                            path: innerEntry.fullPath.startsWith('/')
                                                ? innerEntry.fullPath.substring(1)
                                                : innerEntry.fullPath,
                                        };
                                        fileResolve(fileWithPath);
                                    }, fileReject);
                                });
                            }
                            if (innerEntry.isDirectory) {
                                return readDirectory(innerEntry);
                            }
                            return Promise.resolve(null);
                        });
                        const files = (await Promise.all(filePromises)).flat().filter(Boolean);
                        resolve(files);
                    } catch (err) {
                        reject(err);
                    }
                } else {
                    allEntries.push(...entries);
                    readEntries();
                }
            }, reject);
        };
        readEntries();
    });
};


/**
 * A hook to manage drag-and-drop functionality for file attachments.
 * @param {object} config - Configuration object.
 * @param {Function} config.addImageAttachments - Handler to add image files.
 * @param {Function} config.addTextAttachment - Handler to add a single text file.
 * @param {Function} config.addFolderAttachments - Handler to add multiple files from a folder structure.
 * @param {Function} config.onVideoFiles - Handler to process dropped video files.
 * @param {Function} config.onAudioFiles - Handler to process dropped audio files.
 * @param {boolean} config.isEnabled - Feature flag to enable/disable the hook.
 * @returns {object} An object containing the drag state and props for the drop zone.
 */
export const useDragAndDrop = ({
    addImageAttachments,
    addPdfAttachments,
    addTextAttachment,
    addFolderAttachments,
    onVideoFiles,
    onAudioFiles,
    isEnabled
}) => {
    const [isDragOverWidget, setIsDragOverWidget] = useState(false);
    const dragCounterRef = useRef(0);

    const onDragEnter = useCallback((e) => {
        if (isEnabled && eventContainsFiles(e)) {
            e.preventDefault();
            dragCounterRef.current++;
            setIsDragOverWidget(true);
        }
    }, [isEnabled]);

    const onDragOver = useCallback((e) => {
        if (isEnabled && eventContainsFiles(e)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        }
    }, [isEnabled]);

    const onDragLeave = useCallback((e) => {
        if (isEnabled) {
            e.preventDefault();
            dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
            if (dragCounterRef.current === 0) {
                setIsDragOverWidget(false);
            }
        }
    }, [isEnabled]);

    const onDrop = useCallback(async (e) => {
        if (!isEnabled || !e.dataTransfer?.items) return;

        e.preventDefault();
        dragCounterRef.current = 0;
        setIsDragOverWidget(false);

        const items = Array.from(e.dataTransfer.items);

        const processingPromises = items.map(item => {
            const entry = item.webkitGetAsEntry();
            if (entry) {
                if (entry.isFile) {
                    return new Promise(res => entry.file(f => res(f), () => res(null)));
                }
                if (entry.isDirectory) {
                    return readDirectory(entry);
                }
            }
            return Promise.resolve(null);
        });

        try {
            const allFilesNested = await Promise.all(processingPromises);
            const allItems = allFilesNested.flat().filter(Boolean);

            const imageFiles = [];
            const pdfFiles = [];
            const videoFiles = [];
            const audioFiles = [];
            const textFilesFromFolders = [];
            const individualTextFiles = [];

            // Audio mime type wins over the video check so audio in a .webm
            // container is not misclassified as video.
            const classify = (file) => {
                if (isImageFile(file)) return 'image';
                if (isPdfFile(file)) return 'pdf';
                if (file.type?.startsWith('audio/') || (isAudioFile(file) && !isVideoFile(file))) return 'audio';
                if (isVideoFile(file)) return 'video';
                if (isKnownTextFile(file)) return 'text';
                return null;
            };

            for (const item of allItems) {
                const isWrapped = Boolean(item.file && item.path);
                const file = isWrapped ? item.file : item;

                if (!(file instanceof File)) continue;

                switch (classify(file)) {
                    case 'image':
                        imageFiles.push(file);
                        break;
                    case 'pdf':
                        pdfFiles.push(file);
                        break;
                    case 'audio':
                        // Audio from inside a dropped folder is not a
                        // transcription source; skip it like other media.
                        if (!isWrapped) audioFiles.push(file);
                        break;
                    case 'video':
                        videoFiles.push(file);
                        break;
                    case 'text':
                        if (isWrapped) textFilesFromFolders.push(item);
                        else individualTextFiles.push(file);
                        break;
                    default:
                        break;
                }
            }

            if (imageFiles.length > 0) {
                addImageAttachments(imageFiles);
            }
            if (pdfFiles.length > 0) {
                addPdfAttachments(pdfFiles);
            }
            if (textFilesFromFolders.length > 0) {
                addFolderAttachments(textFilesFromFolders);
            }
            if (individualTextFiles.length > 0) {
                individualTextFiles.forEach(file => addTextAttachment(file));
            }
            if (videoFiles.length > 0 && onVideoFiles) {
                onVideoFiles(videoFiles);
            }
            if (audioFiles.length > 0 && onAudioFiles) {
                onAudioFiles(audioFiles);
            }
        } catch (error) {
            console.error("Error processing dropped files:", error);
            alert("An error occurred while trying to attach the dropped files. Please try again.");
        }
    }, [isEnabled, addImageAttachments, addPdfAttachments, addTextAttachment, addFolderAttachments, onVideoFiles, onAudioFiles]);

    return {
        isDragOverWidget,
        dropZoneProps: {
            onDragEnter,
            onDragOver,
            onDragLeave,
            onDrop
        }
    };
};