/* src/AidaWidget/AttachmentModal.jsx */
import React, { useRef, useState, useEffect } from 'react';
import { HiXMark, HiPhoto, HiDocumentText, HiDocument, HiGlobeAlt, HiArrowPath, HiOutlineFolder, HiOutlineComputerDesktop, HiOutlineVideoCamera, HiClock, HiChevronLeft, HiChevronRight } from 'react-icons/hi2';
import { getTextFileAccept } from './utils/fileUtils';
import { getUrlHistory, removeUrlFromHistory, clearUrlHistory } from './hooks/useAttachments';
import AttachmentItem from './AttachmentItem';
import AttachmentPreview from './AttachmentPreview';
import { useAppTranslation } from './i18n/hooks/useAppTranslation';

const AttachmentModal = ({
    isOpen,
    onClose,
    attachments,
    onAddImages,
    onAddPdfs,
    onAddText,
    onAddFolder,
    onAddUrl,
    onAddMedia, // audio/video files routed into the transcription flow
    onReadPage,
    isReadingPage,
    onRemove,
    onClearAll,
    onImagePreview,
    theme = 'dark',
    isReadOnly = false,
    navTotal = 0,
    navIndex = -1,
    navLabel = '',
    onNavigate,
}) => {
    const { t } = useAppTranslation('AIDA');
    const imageInputRef = useRef(null);
    const pdfInputRef = useRef(null);
    const textInputRef = useRef(null);
    const folderInputRef = useRef(null);
    const mediaInputRef = useRef(null);
    const [urlInput, setUrlInput] = useState('');
    const [activeTab, setActiveTab] = useState('all');
    const [previewingAttachment, setPreviewingAttachment] = useState(null);
    const [urlHistory, setUrlHistory] = useState([]);
    const [isUrlFocused, setIsUrlFocused] = useState(false);

    // Refresh the history each time the modal opens so entries added from
    // the LinkPopover flow (or another surface) show up immediately.
    useEffect(() => {
        if (isOpen) setUrlHistory(getUrlHistory());
    }, [isOpen]);

    // Navigating to a different message closes any open text preview so the
    // list for the new message is what the user sees.
    useEffect(() => { setPreviewingAttachment(null); }, [navIndex]);

    // A derived state to check if any URL is currently being scraped.
    const isScraping = attachments.some(att => att.status === 'scraping');

    if (!isOpen) return null;

    const handleAddUrl = () => {
        // Prevent adding new URL while one is already scraping.
        if (urlInput.trim() && !isScraping) {
            onAddUrl(urlInput);
            setUrlInput('');
            setIsUrlFocused(false);
        }
    };

    // Browsers block opening data: URLs in a new tab, so convert to a blob: URL first.
    // Uses atob instead of fetch(dataUrl) because host pages' CSP may block fetching data: URLs.
    const openPdf = (dataUrl) => {
        try {
            const binary = atob(dataUrl.split(',')[1]);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            window.open(url, '_blank', 'noopener,noreferrer');
            // Give the new tab time to load before freeing the memory
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (e) {
            console.error('Failed to open PDF', e);
            alert(t('attachments.couldNotOpenPdf'));
        }
    };

    const handlePreview = (attachment) => {
        if (attachment.type === 'image') {
            if (onImagePreview) onImagePreview(attachment);
        } else if (attachment.type === 'pdf') {
            if (attachment.src) openPdf(attachment.src);
        } else if (attachment.type === 'text') {
            setPreviewingAttachment(attachment);
        }
    };

    const filteredAttachments = activeTab === 'all'
        ? attachments
        : attachments.filter(att => {
            if (activeTab === 'images') return att.type === 'image';
            if (activeTab === 'pdfs') return att.type === 'pdf';
            if (activeTab === 'text') return att.type === 'text';
            // Also show scraped URLs in the 'text' tab after success
            if (activeTab === 'urls') return att.type === 'url';
            return true;
        });

    const isDark = theme === 'dark';
    const surfaceClasses = isDark ? 'bg-gray-900 text-gray-100 border border-gray-800' : 'bg-white text-gray-900 border border-gray-200';
    const borderClasses = isDark ? 'border-gray-800' : 'border-gray-200';

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-black/50" onClick={onClose} />
            <div className={`relative z-10 w-11/12 max-w-lg ${surfaceClasses} rounded-xl shadow-2xl flex flex-col max-h-[80vh]`}>

                {previewingAttachment ? (
                    <AttachmentPreview
                        attachment={previewingAttachment}
                        onBack={() => setPreviewingAttachment(null)}
                        theme={theme}
                    />
                ) : (
                    <>
                        <div className={`flex items-center justify-between gap-2 p-4 border-b ${borderClasses}`}>
                            <div className="flex items-center gap-2 min-w-0">
                                <h2 className="text-lg font-semibold whitespace-nowrap">{t('attachments.count', { count: attachments.length })}</h2>
                                {navTotal > 0 && (
                                    <div className="flex items-center gap-0.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => onNavigate?.(-1)}
                                            disabled={navIndex <= 0}
                                            className={`p-1 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}
                                            title={t('attachments.olderTitle')}
                                            aria-label={t('attachments.prevAria')}
                                        >
                                            <HiChevronLeft className="w-4 h-4" />
                                        </button>
                                        <span
                                            className={`min-w-[3.5rem] text-center font-mono text-xs font-semibold ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
                                            title={navLabel}
                                        >
                                            {navIndex >= navTotal ? t('attachments.current') : `${navIndex + 1}/${navTotal}`}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => onNavigate?.(1)}
                                            disabled={navIndex >= navTotal}
                                            className={`p-1 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}
                                            title={t('attachments.newerTitle')}
                                            aria-label={t('attachments.nextAria')}
                                        >
                                            <HiChevronRight className="w-4 h-4" />
                                        </button>
                                    </div>
                                )}
                                {attachments.length > 0 && onClearAll && (
                                    <button
                                        type="button"
                                        onClick={onClearAll}
                                        className={`text-sm font-medium transition-colors shrink-0 ${isDark
                                                ? 'text-red-400/90 hover:text-red-400'
                                                : 'text-red-600 hover:text-red-700'
                                            }`}
                                        title={t('attachments.clearAllTitle')}
                                    >
                                        {t('attachments.clearAll')}
                                    </button>
                                )}
                            </div>
                            <button type="button" onClick={onClose} className={`p-1 rounded-lg shrink-0 ${isDark ? 'hover:bg-gray-800' : 'hover:bg-gray-100'}`} aria-label={t('common.close')}>
                                <HiXMark className="w-5 h-5" />
                            </button>
                        </div>
                        <div className={`flex gap-1 px-4 pt-3 border-b ${borderClasses}`}>
                            {['all', 'images', 'pdfs', 'text', 'urls'].map(tab => (
                                <button
                                    key={tab}
                                    type="button"
                                    onClick={() => setActiveTab(tab)}
                                    className={`px-3 py-2 text-sm font-medium rounded-t-lg transition-colors ${activeTab === tab
                                            ? (isDark ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-900')
                                            : (isDark ? 'text-gray-400 hover:text-gray-200' : 'text-gray-600 hover:text-gray-900')
                                        }`}
                                >
                                    {t(`attachments.tabs.${tab}`)}
                                </button>
                            ))}
                        </div>
                        <div className="flex-1 overflow-y-auto p-4 space-y-2 min-h-[200px] max-h-[400px] custom-scrollbar">
                            {filteredAttachments.length === 0 ? (
                                <div className={`text-center py-8 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                                    <p>{t('attachments.empty')}</p>
                                    <p className="text-sm mt-1">{t('attachments.emptyHint')}</p>
                                </div>
                            ) : (
                                filteredAttachments.map(attachment => (
                                    <AttachmentItem
                                        key={attachment.id}
                                        attachment={attachment}
                                        onRemove={onRemove}
                                        onPreview={handlePreview}
                                        theme={theme}
                                    />
                                ))
                            )}
                        </div>

                        {!isReadOnly && (
                            <div className={`p-4 border-t space-y-3 ${borderClasses}`}>

                                {/* Hidden file inputs */}
                                <input ref={imageInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); if (files.length) onAddImages(files); e.target.value = ''; }} />
                                <input ref={pdfInputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); if (files.length) onAddPdfs(files); e.target.value = ''; }} />
                                <input ref={textInputRef} type="file" accept={getTextFileAccept()} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) onAddText(file); e.target.value = ''; }} />

                                <input
                                    ref={folderInputRef}
                                    type="file"
                                    webkitdirectory=""
                                    directory=""
                                    multiple
                                    className="hidden"
                                    onChange={(e) => {
                                        const files = Array.from(e.target.files || []);
                                        if (files.length > 0) {
                                            const filesWithPaths = files.map(file => ({
                                                file: file,
                                                path: file.webkitRelativePath,
                                            }));
                                            onAddFolder(filesWithPaths);
                                        }
                                        e.target.value = ''; // Clear input for re-selection
                                    }}
                                />

                                {/* Audio/video for the transcription flow. The parent
                                    closes this modal before queuing the files so the
                                    conversion dialog and input capsules are visible. */}
                                <input
                                    ref={mediaInputRef}
                                    type="file"
                                    accept="audio/*,video/*"
                                    multiple
                                    className="hidden"
                                    onChange={(e) => {
                                        const files = Array.from(e.target.files || []);
                                        if (files.length > 0 && onAddMedia) onAddMedia(files);
                                        e.target.value = '';
                                    }}
                                />

                                {/* Action buttons */}
                                <div className="grid grid-cols-3 gap-3">
                                    <button type="button" onClick={() => imageInputRef.current?.click()} className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-lg border transition-colors ${isDark ? 'border-gray-700 bg-gray-800/50 hover:bg-gray-800' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`} title={t('attachments.addImages')}>
                                        <HiPhoto className="w-6 h-6" />
                                        <span className="text-xs font-medium">{t('attachments.images')}</span>
                                    </button>
                                    <button type="button" onClick={() => pdfInputRef.current?.click()} className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-lg border transition-colors ${isDark ? 'border-gray-700 bg-gray-800/50 hover:bg-gray-800' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`} title={t('attachments.addPdfs')}>
                                        <HiDocument className="w-6 h-6" />
                                        <span className="text-xs font-medium">{t('attachments.pdf')}</span>
                                    </button>
                                    <button type="button" onClick={() => textInputRef.current?.click()} className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-lg border transition-colors ${isDark ? 'border-gray-700 bg-gray-800/50 hover:bg-gray-800' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`} title={t('attachments.addTextFile')}>
                                        <HiDocumentText className="w-6 h-6" />
                                        <span className="text-xs font-medium">{t('attachments.textFile')}</span>
                                    </button>
                                    <button type="button" onClick={() => folderInputRef.current?.click()} className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-lg border transition-colors ${isDark ? 'border-gray-700 bg-gray-800/50 hover:bg-gray-800' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`} title={t('attachments.addFolder')}>
                                        <HiOutlineFolder className="w-6 h-6" />
                                        <span className="text-xs font-medium">{t('attachments.folder')}</span>
                                    </button>

                                    {onAddMedia && (
                                        <button type="button" onClick={() => mediaInputRef.current?.click()} className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-lg border transition-colors ${isDark ? 'border-gray-700 bg-gray-800/50 hover:bg-gray-800' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`} title={t('attachments.addMedia')}>
                                            <HiOutlineVideoCamera className="w-6 h-6" />
                                            <span className="text-xs font-medium">{t('attachments.audioVideo')}</span>
                                        </button>
                                    )}

                                    {onReadPage && (
                                        <button
                                            type="button"
                                            onClick={onReadPage}
                                            disabled={isReadingPage}
                                            className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-lg border transition-colors disabled:opacity-50 disabled:cursor-wait ${isDark ? 'border-gray-700 bg-gray-800/50 hover:bg-gray-800' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`}
                                            title={t('attachments.readPage')}
                                        >
                                            {isReadingPage ? <HiArrowPath className="w-6 h-6 animate-spin" /> : <HiOutlineComputerDesktop className="w-6 h-6" />}
                                            <span className="text-xs font-medium">{t('attachments.readPageShort')}</span>
                                        </button>
                                    )}
                                </div>

                                {/* URL input with recent-links dropdown */}
                                <div className="relative flex items-center">
                                    {isUrlFocused && urlHistory.length > 0 && (
                                        <div className={`absolute bottom-full left-0 right-0 mb-1 rounded-lg border shadow-xl overflow-hidden z-10 max-h-40 overflow-y-auto custom-scrollbar ${isDark ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200'}`}>
                                            <div className={`flex items-center justify-between px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider border-b ${isDark ? 'text-gray-500 border-gray-700' : 'text-gray-400 border-gray-100'}`}>
                                                <span className="flex items-center gap-1"><HiClock className="w-3 h-3" /> {t('attachments.recentLinks')}</span>
                                                <button
                                                    type="button"
                                                    onMouseDown={(e) => { e.preventDefault(); clearUrlHistory(); setUrlHistory([]); }}
                                                    className="underline underline-offset-2 hover:opacity-80 normal-case tracking-normal"
                                                >
                                                    {t('common.clear')}
                                                </button>
                                            </div>
                                            {urlHistory.map((url) => (
                                                <div key={url} className={`group flex items-center gap-1 px-2 ${isDark ? 'hover:bg-gray-700/50' : 'hover:bg-gray-50'}`}>
                                                    <button
                                                        type="button"
                                                        onMouseDown={(e) => { e.preventDefault(); setUrlInput(url); }}
                                                        className="flex-1 min-w-0 text-left text-xs truncate py-2"
                                                        title={url}
                                                    >
                                                        {url}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onMouseDown={(e) => {
                                                            e.preventDefault();
                                                            removeUrlFromHistory(url);
                                                            setUrlHistory(getUrlHistory());
                                                        }}
                                                        className={`p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity ${isDark ? 'text-gray-500 hover:text-gray-300' : 'text-gray-400 hover:text-gray-600'}`}
                                                        aria-label={t('attachments.removeFromHistory')}
                                                        title={t('attachments.removeFromHistory')}
                                                    >
                                                        <HiXMark className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                        {isScraping
                                            ? <HiArrowPath className={`w-5 h-5 animate-spin ${isDark ? 'text-gray-400' : 'text-gray-500'}`} />
                                            : <HiGlobeAlt className={`w-5 h-5 ${isDark ? 'text-gray-500' : 'text-gray-400'}`} />
                                        }
                                    </span>

                                    <input
                                        type="url"
                                        value={urlInput}
                                        onChange={(e) => setUrlInput(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddUrl(); } }}
                                        onFocus={() => setIsUrlFocused(true)}
                                        onBlur={() => setIsUrlFocused(false)}
                                        placeholder={t('attachments.urlPlaceholder')}
                                        disabled={isScraping}
                                        className={`w-full text-sm pl-10 pr-20 py-2.5 rounded-lg border ${isDark ? 'bg-gray-800 border-gray-700 text-gray-100 placeholder-gray-500' : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'} focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed`}
                                    />

                                    <button
                                        type="button"
                                        onClick={handleAddUrl}
                                        disabled={!urlInput.trim() || isScraping}
                                        className={`absolute right-1.5 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-wait ${isDark ? 'bg-blue-600 hover:bg-blue-500 text-white disabled:bg-blue-600/50' : 'bg-blue-600 hover:bg-blue-700 text-white disabled:bg-blue-600/50'}`}
                                    >
                                        {isScraping ? t('attachments.reading') : t('attachments.read')}
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default AttachmentModal;