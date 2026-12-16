// src/AidaWidget/AidaWidget.jsx
import React, { useState, useEffect, useCallback, useMemo, useRef, memo } from 'react';
import { HiExclamationTriangle } from 'react-icons/hi2';
import SevenSegmentDisplay from './SevenSegmentDisplay';
import ChatHeader from './ChatHeader';
import ChatDisplay from './ChatDisplay';
import AttachmentModal from './AttachmentModal';
import ErrorModal from './ErrorModal';
import EmbedModal from './EmbedModal';
import ShareModal from './ShareModal';
import './AidaWidget.css';
import ChatInput from './ChatInput';
import AppearanceModal, { THEMES } from './AppearanceModal';
import LocalModelsModal from './localModels/LocalModelsModal';
import { useInfoSlides } from './headerInfo/useInfoSlides';
import { useCredits } from './headerInfo/useCredits';
import AttachmentMismatchModal from './AttachmentMismatchModal';
import { findUnsupportedAttachments, findUnsupportedAttachmentsInHistory, getUnsupportedAttachmentTypes } from './utils/modelCapabilities';
import { isVideoFile, isAudioFile, isServerSupportedAudio } from './utils/fileUtils';
import {
    useWidgetState,
    useModal,
    useChatMessages,
    useResizableSidebar,
    useChatHistory,
    useChatAPI,
    useVoiceInput,
    LARGE_MEDIA_BYTES,
    useCountdown,
    useAttachments,
    useDisplayAnimation,
    useDragAndDrop,
    useOllama,
    useChromeAI,
} from './hooks';

import { CHAT_URL, TRANSCRIPTION_URL, MODELS_URL } from './utils/apiConfig';
import { getSupportedEfforts, getDefaultEffort, resolveEffort, buildReasoningConfig } from './utils/reasoning';
import { useAppTranslation } from './i18n/hooks/useAppTranslation';
import i18n from './i18n';

// Memoized so the input subtree is skipped on every streaming token.
const MemoizedChatInput = memo(ChatInput);

// Audio mime type wins over the video check so audio in a .webm container is
// not misclassified as video (same rule the drag-and-drop classifier uses).
const isAudioLike = (file) =>
    Boolean(file) && (file.type?.startsWith('audio/') || (isAudioFile(file) && !isVideoFile(file)));

// Builds "4 video files" or "2 video files and 1 audio file" for the
// conversion confirmation dialog. Labels resolve through aida.json
// (widget.mediaConversion.videoFile / .audioFile) so they translate.
const describePendingMedia = (files, t) => {
    let videos = 0;
    let audios = 0;
    for (const file of files) {
        if (isAudioLike(file)) audios += 1;
        else videos += 1;
    }
    const parts = [];
    if (videos > 0) parts.push(t('widget.mediaConversion.videoFile', { count: videos }));
    if (audios > 0) parts.push(t('widget.mediaConversion.audioFile', { count: audios }));
    return parts.join(t('widget.mediaConversion.listJoiner'));
};

const DEFAULT_MODELS = [
    { value: 'nvidia/nemotron-3-ultra-550b-a55b:free', label: 'Nemotron 3 Ultra 550B (Free)', category: 'reasoning' },
    { value: 'deepseek/deepseek-v4.1-flash', label: 'Deepseek 4.1 Flash', category: 'reasoning' },
    { value: 'deepseek/deepseek-v4-pro', label: 'Deepseek 4 Pro', category: 'reasoning' },
    { value: 'deepseek/deepseek-v3.2', label: 'Deepseek 3.2', category: 'reasoning' },
    { value: 'deepseek/deepseek-chat-v3-0324', label: 'Deepseek V3', category: 'reasoning' },
    { value: 'openai/gpt-5.1', label: 'GPT-5.1', category: 'reasoning' },
    { value: 'google/gemini-3.1-pro-preview', label: 'Gemini Pro 3 (Reasoner)', category: 'reasoning' },
    { value: 'google/gemini-3.5-flash', label: 'Gemini Flash 3.5 Pre', category: 'reasoning' },
    { value: 'google/gemini-3.1-flash-lite-preview', label: 'Gemini Flash 3 Pre', category: 'chat' },
    { value: '~anthropic/claude-sonnet-latest', label: 'Claude Sonnet Latest', category: 'reasoning' },
    { value: '~anthropic/claude-haiku-latest', label: 'Claude Haiku Latest', category: 'reasoning' },
    { value: 'google/gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image', category: 'vision' },
    { value: 'openai/gpt-5.1', label: 'GPT-5.1', category: 'chat' },
    { value: 'perplexity/sonar', label: 'Perplexity Sonar', category: 'chat' },
    { value: 'z-ai/glm-5.2', label: 'GLM-5.2', category: 'reasoning' },
    { value: 'qwen/qwen3.7-max', label: 'Qwen 3.7 Max', category: 'reasoning' },
    { value: 'minimax/minimax-m3', label: 'MiniMax M3', category: 'reasoning' },
    { value: 'moonshotai/kimi-k2.7-code', label: 'Kimi K2.7 Code', category: 'reasoning' },
    { value: 'xiaomi/mimo-v2.5-pro', label: 'MiMo v2.5 Pro', category: 'reasoning' },
];

const DEFAULT_AUDIO_MODELS = [
    { value: 'whisper-1', label: 'OpenAI Whisper', category: 'audio' },
    { value: 'whisper-1|translate', label: 'OpenAI Whisper (Translate to EN)', category: 'audio' },
    { value: 'saaras:v3', label: 'Sarvam Saaras v3', category: 'audio' },
    { value: 'saaras:v3|translate', label: 'Sarvam Saaras v3 (Translate to EN)', category: 'audio' }
];

const normalizeModels = (list = []) => list.map((m) => ({
    value: m.id,
    label: m.name,
    category: m.category,
    modality: m.modality,
    contextLength: m.context_length,
    pricing: m.pricing,
    description: m.description,
    available: m.available,
    reason: m.reason,
    reasoning: m.reasoning || null
}));

const defaultProps = {
    apiConfig: { chatUrl: CHAT_URL, transcriptionUrl: TRANSCRIPTION_URL },
    language: 'en',
    translations: { transcribing: 'Transcribing...', inputPlaceholder: 'Type a message to Aida...' },
    user: {},
    pageContext: {},
    models: [],
    audioModels: [],
    memoryAdapter: null,
    historyUrl: null,
    modelPageBaseUrl: null,
    // Optional SPA navigation callback from the host page. When absent the
    // widget falls back to window.location.assign (full page reload).
    navigate: null,
    features: {
        resizable: true,
        modelSelection: true,
        voiceInput: true,
        webSearch: true,
        imageUpload: true,
        retryMessage: true,
        customInstructions: true,
        historyProjects: true,
        paymentLink: null
    }
};

const AidaWidget = (props) => {
    const { t } = useAppTranslation('AIDA');
    const {
        apiConfig,
        user,
        language,
        translations,
        pageContext,
        features,
        models,
        audioModels,
        memoryAdapter,
        historyUrl,
        modelPageBaseUrl,
        navigate,
    } = { ...defaultProps, ...props };

    const attachmentsEnabled = Boolean(features?.imageUpload);

    const [fetchedModels, setFetchedModels] = useState([]);
    const [fetchedAudioModels, setFetchedAudioModels] = useState([]);

    const [searchedModels, setSearchedModels] = useState(null);
    const [isSearchingModels, setIsSearchingModels] = useState(false);
    const searchTimeoutRef = useRef(null);

    const [recentModelValues, setRecentModelValues] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem('aida-recent-models'));
            return Array.isArray(saved) ? saved : [];
        } catch {
            return [];
        }
    });

    // Load models from API and resolve metadata for the currently selected model
    useEffect(() => {
        const loadModels = async () => {
            try {
                const res = await fetch(`${MODELS_URL}?full=true`);
                if (!res.ok) throw new Error('Failed to fetch models');
                const data = await res.json();

                const textModels = normalizeModels(data.text);
                const audioModels = normalizeModels(data.audio);
                setFetchedModels(textModels);
                setFetchedAudioModels(audioModels);

                // If the currently selected model is not in the fetched list, search for it
                const selectedValue = selectedModel?.value;
                if (selectedValue && !selectedValue.startsWith('ollama:') && !selectedValue.startsWith('chrome:')) {
                    const found = textModels.find(m => m.value === selectedValue) || audioModels.find(m => m.value === selectedValue);
                    if (!found) {
                        // Search for the model by name to get its metadata
                        try {
                            const searchRes = await fetch(`${MODELS_URL}?q=${encodeURIComponent(selectedValue)}`);
                            if (searchRes.ok) {
                                const searchData = await searchRes.json();
                                const searchTextModels = normalizeModels(searchData.text || []);
                                const searchAudioModels = normalizeModels(searchData.audio || []);
                                const foundInSearch = searchTextModels.find(m => m.value === selectedValue) || searchAudioModels.find(m => m.value === selectedValue);
                                if (foundInSearch) {
                                    setSelectedModel(foundInSearch);
                                }
                            }
                        } catch (searchErr) {
                            console.warn('Failed to search for selected model metadata:', searchErr);
                        }
                    }
                }
            } catch (err) {
                console.error('Failed to load models from API:', err);
            }
        };
        loadModels();
    }, []); // Run once on mount

    const availableModels = (fetchedModels.length > 0) ? fetchedModels : ((models && models.length > 0) ? models : DEFAULT_MODELS);
    const availableAudioModels = (fetchedAudioModels.length > 0) ? fetchedAudioModels : ((audioModels && audioModels.length > 0) ? audioModels : DEFAULT_AUDIO_MODELS);

    const handleSearchModels = useCallback((query) => {
        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
        }
        if (!query.trim()) {
            setSearchedModels(null);
            setIsSearchingModels(false);
            return;
        }
        setIsSearchingModels(true);
        searchTimeoutRef.current = setTimeout(async () => {
            try {
                const res = await fetch(`${MODELS_URL}?q=${encodeURIComponent(query)}`);
                if (!res.ok) throw new Error('Failed to search models');
                const data = await res.json();
                setSearchedModels({
                    text: normalizeModels(data.text),
                    audio: normalizeModels(data.audio)
                });
            } catch (err) {
                console.error('Failed to search models from API:', err);
                setSearchedModels({ text: [], audio: [] });
            } finally {
                setIsSearchingModels(false);
            }
        }, 400);
    }, []);

    const addRecentModel = useCallback((modelValue, modelType, model) => {
        setRecentModelValues((prev) => {
            const next = [
                { value: modelValue, type: modelType },
                ...prev.filter((m) => m.value !== modelValue)
            ].slice(0, 5);
            try {
                localStorage.setItem('aida-recent-models', JSON.stringify(next));
            } catch (e) {
                console.warn('Could not save recent models to localStorage', e);
            }
            return next;
        });

        // Store the full model object as the selected model
        if (model && model.value) {
            if (modelType === 'audio') {
                setSelectedAudioModel(model);
            } else {
                setSelectedModel(model);
            }
        }
    }, []);

    // Initialize selectedModel and selectedAudioModel as objects
    const [selectedModel, setSelectedModel] = useState(() => {
        const saved = localStorage.getItem('aida-selected-model');
        if (saved?.startsWith('ollama:') || saved?.startsWith('chrome:')) {
            return { value: saved };
        }
        const fallbackModels = (models && models.length > 0) ? models : DEFAULT_MODELS;
        const found = fallbackModels.find((m) => m.value === saved);
        if (found) return found;
        // Keep models picked from the model explorer even when they are not in
        // the default list. Full metadata is resolved once the models API responds.
        return saved ? { value: saved } : fallbackModels[0];
    });

    const [selectedAudioModel, setSelectedAudioModel] = useState(() => {
        const saved = localStorage.getItem('aida-selected-audio-model');
        if (saved?.startsWith('chrome:')) {
            return { value: saved };
        }
        const fallbackAudio = (audioModels && audioModels.length > 0) ? audioModels : DEFAULT_AUDIO_MODELS;
        const found = fallbackAudio.find((m) => m.value === saved);
        return found || fallbackAudio[0];
    });

    const [contextLimit, setContextLimit] = useState(() => {
        const stored = localStorage.getItem('aida-context-limit');
        return stored ? Number(stored) : 10;
    });

    const [reasoningEffort, setReasoningEffort] = useState(null);

    const [textSize, setTextSize] = useState(() => {
        try {
            return parseInt(localStorage.getItem('aida-text-size') || '100', 10);
        } catch (e) {
            return 100;
        }
    });

    const [isAppearanceModalOpen, setIsAppearanceModalOpen] = useState(false);

    useEffect(() => { localStorage.setItem('aida-selected-model', selectedModel?.value || ''); }, [selectedModel]);
    useEffect(() => { localStorage.setItem('aida-selected-audio-model', selectedAudioModel?.value || ''); }, [selectedAudioModel]);
    useEffect(() => { localStorage.setItem('aida-context-limit', contextLimit); }, [contextLimit]);

    const chromeAI = useChromeAI(true);
    const ollama = useOllama();

    // Helper: find full model object from available, searched, and local lists.
    // Returns a safe text-only default when the value cannot be resolved, so
    // the capability gate never treats an unknown model as multimodal.
    const lookupModelObject = useCallback((value) => {
        const allModels = [
            ...availableModels,
            ...(searchedModels?.text || []),
            ...ollama.models,
            ...chromeAI.chatModels,
        ];
        const found = allModels.find(m => m.value === value);
        return found || { value: value || '', modality: 'text->text', category: 'chat' };
    }, [availableModels, searchedModels, ollama.models, chromeAI.chatModels]);

    // selectedModel can be a bare { value } restored from localStorage. Prefer
    // the already-resolved object when it carries metadata (e.g. a model picked
    // from search results), and only fall back to a lookup by value otherwise.
    const resolvedSelectedModel = useMemo(() => {
        if (selectedModel?.modality) return selectedModel;
        return lookupModelObject(selectedModel?.value || '');
    }, [lookupModelObject, selectedModel]);

    const lookupAudioModelObject = useCallback((value) => {
        const allAudio = [...availableAudioModels, ...chromeAI.audioModels];
        return allAudio.find(m => m.value === value) || { value };
    }, [availableAudioModels, chromeAI.audioModels]);

    const handleSetSelectedModel = useCallback((model) => {
        if (typeof model === 'string') {
            const found = lookupModelObject(model);
            setSelectedModel(found);
        } else if (model && model.value) {
            setSelectedModel(model);
        }
    }, [lookupModelObject]);

    const handleSetSelectedAudioModel = useCallback((model) => {
        if (typeof model === 'string') {
            const found = lookupAudioModelObject(model);
            setSelectedAudioModel(found);
        } else if (model && model.value) {
            setSelectedAudioModel(model);
        }
    }, [lookupAudioModelObject]);

    const selectedModelReasoning = useMemo(() => {
        if (!features.modelSelection) return null;
        const value = selectedModel?.value || '';
        if (value.startsWith('ollama:') || value.startsWith('chrome:')) return null;

        // First try the selected model object itself, then fallback to availableModels
        const found = availableModels.find(m => m.value === value);
        return found?.reasoning || selectedModel?.reasoning || null;
    }, [features.modelSelection, selectedModel, availableModels]);

    const reasoningEfforts = useMemo(() => getSupportedEfforts(selectedModelReasoning), [selectedModelReasoning]);
    const defaultReasoningEffort = useMemo(() => getDefaultEffort(selectedModelReasoning), [selectedModelReasoning]);
    const activeReasoningEffort = useMemo(() => resolveEffort(selectedModelReasoning, reasoningEffort), [selectedModelReasoning, reasoningEffort]);

    useEffect(() => {
        document.documentElement.style.setProperty('--aida-text-size-factor', `${textSize / 100}`);
        localStorage.setItem('aida-text-size', textSize.toString());
    }, [textSize]);

    const [isWebSearchEnabled, setIsWebSearchEnabled] = useState(false);
    const [editingMessageId, setEditingMessageId] = useState(null);
    const [editDraft, setEditDraft] = useState('');
    const [customPrompt, setCustomPrompt] = useState(() => localStorage.getItem('aida-widget-prompt') || '');
    const [promptDraft, setPromptDraft] = useState('');
    const [imagePreview, setImagePreview] = useState(null);
    const [viewingMessageAttachments, setViewingMessageAttachments] = useState(null);
    const [embedUrl, setEmbedUrl] = useState(null);
    const [sessionToShare, setSessionToShare] = useState(null);

    // Attachment/model capability mismatch flow
    const [pendingMismatch, setPendingMismatch] = useState(null);
    // Incremented to ask ChatInput to open the model picker programmatically
    const [modelMenuTrigger, setModelMenuTrigger] = useState(0);

    // Media conversion confirmation flow (video files, and audio files in
    // formats the transcription endpoint does not accept)
    const [pendingMediaFiles, setPendingMediaFiles] = useState(null);

    const inputRef = useRef(null);
    const inputSelectionRef = useRef(null);
    const [isMobileViewport, setIsMobileViewport] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 768);
    const siteLanguage = language || 'en';

    // The language prop previously only drove RTL + speech; sync it to i18next
    // so every t() call follows it too. 'ar-EG'/'ar-SA' etc. resolve to 'ar'.
    useEffect(() => {
        if (i18n.language !== siteLanguage) {
            i18n.changeLanguage(siteLanguage);
        }
    }, [siteLanguage]);

    const { isOpen, isClosing, isFullscreen, theme, setTheme, setIsFullscreen, toggleChatVisibility } = useWidgetState();
    const { messages, setMessages, getSanitizedMessages, loadMessagesForSession } = useChatMessages(memoryAdapter);
    const {
        historyItems,
        projects,
        currentSession,
        currentSessionId,
        setCurrentSessionId,
        createNewSession,
        updateCurrentSession,
        saveCurrentChatToHistory,
        historyHandlers,
    } = useChatHistory(memoryAdapter, getSanitizedMessages);

    const historyEnabled = Boolean(features.historyProjects && memoryAdapter);

    const { isOpen: isPromptModalOpen, open: openPromptModal, close: closePromptModal } = useModal();
    const { isOpen: isShareModalOpen, open: openShareModal, close: closeShareModal } = useModal();

    const [isLocalModelsModalOpen, setIsLocalModelsModalOpen] = useState(false);
    const [localModelsTab, setLocalModelsTab] = useState('ollama');

    const {
        attachments, setAttachments, addImageAttachments, addPdfAttachments, addTextAttachment, addFolderAttachments,
        addUrlAttachment, addContextAttachment,
        removeAttachment, clearAttachments, isAttachmentModalOpen, openModal: openAttachmentModal, closeModal: closeAttachmentModal
    } = useAttachments();

    const [isReadingPage, setIsReadingPage] = useState(false);

    const handleReadPage = useCallback(async () => {
        if (!features.getPageContext) return;
        setIsReadingPage(true);
        try {
            const contextData = await features.getPageContext();
            if (contextData) {
                const content = contextData.content || contextData;
                const name = contextData.name || 'Page Context.md';
                addContextAttachment(content, name);
            }
        } catch (error) {
            console.error("Failed to read page context:", error);
            alert("Failed to read page context.");
        } finally {
            setIsReadingPage(false);
        }
    }, [features, addContextAttachment]);

    useEffect(() => {
        const handleContextPush = (e) => {
            const { content, name } = e.detail || {};
            if (content) {
                addContextAttachment(content, name || 'Pushed Context.md');
            }
        };
        window.addEventListener('aida-push-context', handleContextPush);
        return () => window.removeEventListener('aida-push-context', handleContextPush);
    }, [addContextAttachment]);

    const {
        isRecording,
        elapsedTime,
        recordings,
        startRecording,
        stopRecording,
        retryTranscription,
        removeRecording,
        isNearingTimeLimit,
        addVideoFile,
        addAudioFile,
        removeMediaRecording,
        retryMediaConversion,
        isConvertingMedia,
    } = useVoiceInput({
        transcriptionUrl: apiConfig.transcriptionUrl,
        selectedAudioModel: selectedAudioModel?.value
    });

    const handleConfirmMediaConversion = useCallback(() => {
        if (pendingMediaFiles) {
            pendingMediaFiles.forEach((file) => (
                isVideoFile(file)
                    // The conversion dialog already carries the large-video
                    // warning, so the per-file confirm inside useVoiceInput
                    // is skipped on this path. Audio files are never gated.
                    ? addVideoFile(file, { sizeWarningAcknowledged: true })
                    : addAudioFile(file)
            ));
        }
        setPendingMediaFiles(null);
    }, [pendingMediaFiles, addVideoFile, addAudioFile]);

    /**
     * Shared entry point for the audio/video transcription flow, used by both
     * drag-and-drop and the attachments modal. Server-supported audio goes
     * straight into the transcription pipeline; videos and other audio
     * formats are queued for the on-device conversion confirmation dialog.
     */
    const queueMediaForTranscription = useCallback((files) => {
        if (!files || files.length === 0) return;
        // Chromium local transcription decodes AAC/OGG/etc. natively, so no
        // conversion is ever needed for those.
        const chromeAudioSelected = selectedAudioModel?.value?.startsWith('chrome:');
        const supported = [];
        const needsConversion = [];
        for (const file of files) {
            if (isAudioLike(file)) {
                if (chromeAudioSelected || isServerSupportedAudio(file)) supported.push(file);
                else needsConversion.push(file);
            } else if (isVideoFile(file)) {
                needsConversion.push(file);
            }
        }
        supported.forEach((file) => addAudioFile(file));
        if (needsConversion.length > 0) {
            setPendingMediaFiles((prev) => [...(prev || []), ...needsConversion]);
        }
    }, [selectedAudioModel, addAudioFile]);

    // Attachments-modal entry point: close the modal first so the conversion
    // dialog and the input capsules are visible, then queue the files exactly
    // like a drop would.
    const handleAddMediaFromModal = useCallback((files) => {
        closeAttachmentModal();
        queueMediaForTranscription(files);
    }, [closeAttachmentModal, queueMediaForTranscription]);

    const { isDragOverWidget, dropZoneProps } = useDragAndDrop({
        isEnabled: attachmentsEnabled,
        addImageAttachments,
        addPdfAttachments,
        addTextAttachment,
        addFolderAttachments,
        onVideoFiles: queueMediaForTranscription,
        onAudioFiles: queueMediaForTranscription,
    });

    const requestFullscreen = useCallback(() => setIsFullscreen(true), [setIsFullscreen]);
    const { sidebarRef, sidebarInlineStyle, resizeHandleProps, isResizing } = useResizableSidebar({
        isOpen,
        isFullscreen,
        isMobileViewport,
        isEnabled: features.resizable,
        onRequestFullscreen: requestFullscreen
    });

    const {
        isLoading,
        lastCost,
        liveReasoning,
        streamResponse,
        stopStreaming,
        apiError,
        clearApiError
    } = useChatAPI({
        apiConfig,
        messages,
        setMessages,
        currentSessionId,
        updateCurrentSession,
        user,
        pageContext,
        customPrompt,
        ollama
    });

    const isTranscribing = recordings.some((r) => r.isTranscribing);

    const getMessageText = useCallback(() => {
        const div = inputRef.current;
        if (!div) return '';
        let text = '';
        div.childNodes.forEach((node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                text += node.textContent;
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                if (node.id.startsWith('capsule-')) {
                    // skip
                } else {
                    text += node.innerText;
                }
            }
        });
        return text;
    }, []);

    const autoSendCallbackRef = useRef(() => { });

    const { countdown: autoSendCountdown, start: startAutoSendTimer, cancel: cancelAutoSendTimer, setIsPaused: setIsSendTimerPaused } = useCountdown(() => autoSendCallbackRef.current(), 3);
    const { countdown: autoRecordCountdown, start: startAutoRecordTimer, cancel: cancelAutoRecordTimer, setIsPaused: setIsRecordTimerPaused } = useCountdown(startRecording, 3);

    const resolveModelName = useCallback((model) => {
        const base = typeof model === 'string' ? model : model?.value || '';
        return isWebSearchEnabled && !base?.startsWith('ollama:') && !base?.startsWith('chrome:')
            ? `${base}:online`
            : base;
    }, [isWebSearchEnabled]);

    // Clears the contenteditable input. Called only after a send has been
    // accepted, so the input is never cleared for a blocked send.
    const clearInput = useCallback(() => {
        const el = inputRef.current;
        if (!el) return;
        el.innerHTML = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }, []);

    // Model, reasoning and web-search metadata attached to every outgoing
    // user message (send, retry and regenerate all use this).
    const buildRequestMeta = useCallback(() => ({
        model: resolveModelName(selectedModel),
        reasoningConfig: activeReasoningEffort ? buildReasoningConfig(activeReasoningEffort) : undefined,
        webSearchEnabled: isWebSearchEnabled,
    }), [resolveModelName, selectedModel, activeReasoningEffort, isWebSearchEnabled]);

    // Checks a pre-windowed slice of history plus the current tray against the
    // selected model's capabilities. Returns null when everything is compatible.
    const evaluateCapabilityMismatch = useCallback((windowedHistory, trayAttachments) => {
        const stripTypes = getUnsupportedAttachmentTypes(resolvedSelectedModel);
        if (stripTypes.size === 0) return null;

        const trayItems = findUnsupportedAttachments(trayAttachments, resolvedSelectedModel);
        const historyItems = findUnsupportedAttachmentsInHistory(windowedHistory, resolvedSelectedModel);

        if (trayItems.length === 0 && historyItems.length === 0) return null;
        return { stripTypes, trayItems, historyItems };
    }, [resolvedSelectedModel]);

    /**
     * Capability gate shared by send, retry and regenerate. Returns true when
     * the request may proceed; otherwise stores the mismatch for the dialog
     * and returns false. `resume` receives the stored mismatch so it can read
     * stripTypes and trayItems.
     */
    const gateAttachments = useCallback((windowedHistory, trayAttachments, text, resume) => {
        const mismatch = evaluateCapabilityMismatch(windowedHistory, trayAttachments);
        if (!mismatch) return true;
        setPendingMismatch({ ...mismatch, text, resume });
        return false;
    }, [evaluateCapabilityMismatch]);

    const stableHandleSendMessage = useCallback((messageTextOverride = null, options = {}) => {
        const {
            attachmentsOverride = null,
            leftoverAttachments = null,
            skipCapabilityCheck = false,
            stripAttachmentTypes = null,
        } = options;
        const activeAttachments = attachmentsOverride ?? attachments;
        const text = messageTextOverride ?? '';
        if ((!text.trim() && activeAttachments.length === 0) || isLoading || isConvertingMedia) return false;

        const runSend = async (sendAttachments, leftover, sendStripTypes) => {
            cancelAutoSendTimer();
            cancelAutoRecordTimer();
            const botMessageId = `bot-${Date.now()}`;
            const imageAttachments = sendAttachments.filter((a) => a.type === 'image');
            let activeSessionId = currentSessionId;

            const userMessage = {
                id: `user-${Date.now()}`,
                sender: 'user',
                text: text.trim(),
                attachments: sendAttachments,
                images: imageAttachments,
                ...buildRequestMeta(),
            };
            const nextMessages = [...messages, userMessage, { id: botMessageId, sender: 'bot', text: '' }];
            setMessages(nextMessages);

            if (historyEnabled) {
                if (!activeSessionId) {
                    activeSessionId = await createNewSession(nextMessages);
                } else {
                    updateCurrentSession(nextMessages);
                }
            }

            // Unsupported tray attachments stay in the tray so they can be
            // re-sent later with a model that supports them.
            if (leftover && leftover.length > 0) {
                setAttachments(leftover);
            } else {
                clearAttachments();
            }
            setEditingMessageId(null);
            if (isWebSearchEnabled) setIsWebSearchEnabled(false);

            const historyForPayload = nextMessages.slice(0, -1);
            await streamResponse({ userMessage, botMessageId, historyForPayload, sessionId: activeSessionId, contextLimit, stripAttachmentTypes: sendStripTypes });
        };

        if (!skipCapabilityCheck) {
            // The request payload includes attachments from previous messages
            // inside the context window, so the gate must cover history too.
            // The new user message occupies one slot of the window, so previous
            // messages get the remaining contextLimit - 1 slots.
            const prevWindow = contextLimit > 1 ? messages.slice(-(contextLimit - 1)) : [];
            const proceed = gateAttachments(prevWindow, activeAttachments, text, (mismatch) => {
                const unsupportedIds = new Set(mismatch.trayItems.map((i) => i.id));
                runSend(
                    activeAttachments.filter((a) => !unsupportedIds.has(a.id)),
                    activeAttachments.filter((a) => unsupportedIds.has(a.id)),
                    mismatch.stripTypes
                );
            });
            if (!proceed) return false;
        }

        runSend(activeAttachments, leftoverAttachments, stripAttachmentTypes)
            .catch((err) => console.error('Send failed to start', err));
        return true;
    }, [
        attachments, isLoading, isConvertingMedia, messages, currentSessionId,
        historyEnabled, createNewSession, updateCurrentSession, streamResponse, setMessages,
        setAttachments, cancelAutoSendTimer, cancelAutoRecordTimer, clearAttachments,
        contextLimit, buildRequestMeta, gateAttachments,
    ]);

    const handleAutoSend = useCallback(() => {
        const text = getMessageText();
        if (text.trim() || attachments.length > 0) {
            const initiated = stableHandleSendMessage(text);
            if (initiated) {
                clearInput();
            }
        }
    }, [getMessageText, stableHandleSendMessage, attachments.length, clearInput]);

    /**
     * Prepares the widget for viewing a host page: phones collapse the widget,
     * desktop exits fullscreen. Runs even when the target is the current page,
     * because the user may need the widget out of the way to see that page.
     */
    const prepareWidgetForHostNavigation = useCallback(() => {
        if (isMobileViewport) {
            if (isOpen) toggleChatVisibility();
        } else if (isFullscreen) {
            setIsFullscreen(false);
        }
    }, [isMobileViewport, isOpen, toggleChatVisibility, isFullscreen, setIsFullscreen]);

    /**
     * Shared navigation policy for leaving the widget to view a host page.
     * Uses the host router for same-origin targets (SPA, no reload) with a
     * full page load as fallback. Returns true when a navigation happened.
     */
    const navigateHostPage = useCallback((url) => {
        let target;
        try {
            target = new URL(url, window.location.href);
        } catch {
            return false; // malformed URL: do nothing instead of navigating to garbage
        }
        if (target.href === window.location.href) return false;

        if (typeof navigate === 'function' && target.origin === window.location.origin) {
            navigate(`${target.pathname}${target.search}${target.hash}`);
        } else {
            window.location.assign(target.href);
        }
        return true;
    }, [navigate]);

    const handleOpenHistory = useCallback(() => {
        prepareWidgetForHostNavigation();
        if (historyUrl) navigateHostPage(historyUrl);
    }, [historyUrl, prepareWidgetForHostNavigation, navigateHostPage]);

    // Opens the model details page, e.g. /model/google/gemini-4-neon.
    // Local models (Ollama, Chromium) have no detail page and are skipped.
    const handleOpenModelPage = useCallback((modelValue) => {
        if (!modelValue) return;
        const cleanValue = String(modelValue).replace(/:online$/, '');
        if (cleanValue.startsWith('ollama:') || cleanValue.startsWith('chrome:')) return;
        prepareWidgetForHostNavigation();
        navigateHostPage(`/model/${cleanValue}`);
    }, [prepareWidgetForHostNavigation, navigateHostPage]);

    useEffect(() => {
        autoSendCallbackRef.current = handleAutoSend;
    }, [handleAutoSend]);

    // --- Attachment / model capability mismatch flow -------------------------
    const mismatchUnsupportedIds = useMemo(
        () => new Set((pendingMismatch?.trayItems || []).map((i) => i.id)),
        [pendingMismatch]
    );

    // "Send without" is viable when something would still go out: text, a
    // supported tray attachment, or history content (stripped of images).
    const canSendWithoutMismatch = Boolean(
        pendingMismatch && (
            (pendingMismatch.historyItems || []).length > 0 ||
            (pendingMismatch.text || '').trim().length > 0 ||
            attachments.some((a) => !mismatchUnsupportedIds.has(a.id))
        )
    );

    const handleMismatchSendWithout = useCallback(() => {
        const pm = pendingMismatch;
        if (!pm) return;
        setPendingMismatch(null);
        pm.resume?.(pm);
        // The send is now confirmed; clear the input that was held for the dialog.
        clearInput();
    }, [pendingMismatch, clearInput]);

    const handleMismatchChangeModel = useCallback(() => {
        if (!pendingMismatch) return;
        setPendingMismatch(null);
        // Input was never cleared, so no restore is needed.
        setModelMenuTrigger((n) => n + 1);
    }, [pendingMismatch]);

    const handleMismatchDismiss = useCallback(() => {
        if (!pendingMismatch) return;
        setPendingMismatch(null);
        // Input was never cleared, so no restore is needed.
    }, [pendingMismatch]);

    const displayText = useDisplayAnimation({ isOpen, isLoading });

    // Auto-send fires once the input is no longer busy. Conversion and
    // transcription form one continuous busy window: when conversion
    // finishes it rolls straight into transcription, so the timer only
    // starts after both are done.
    const prevInputBusyRef = useRef(false);
    const inputBusy = isTranscribing || isConvertingMedia;

    useEffect(() => {
        if (prevInputBusyRef.current && !inputBusy && !isRecording) {
            const text = getMessageText();
            if (text.trim() || attachments.length > 0) {
                startAutoSendTimer();
            }
        }
        prevInputBusyRef.current = inputBusy;
    }, [inputBusy, isRecording, attachments.length, startAutoSendTimer, getMessageText]);

    useEffect(() => {
        if (autoSendCountdown === null) return;

        const cancelTimer = () => {
            cancelAutoSendTimer();
        };

        window.addEventListener('mousemove', cancelTimer);
        window.addEventListener('mousedown', cancelTimer);
        window.addEventListener('keydown', cancelTimer);
        window.addEventListener('touchstart', cancelTimer);
        window.addEventListener('wheel', cancelTimer);

        return () => {
            window.removeEventListener('mousemove', cancelTimer);
            window.removeEventListener('mousedown', cancelTimer);
            window.removeEventListener('keydown', cancelTimer);
            window.removeEventListener('touchstart', cancelTimer);
            window.removeEventListener('wheel', cancelTimer);
        };
    }, [autoSendCountdown, cancelAutoSendTimer]);

    useEffect(() => {
        if (theme === 'custom') {
            try {
                const customTheme = JSON.parse(localStorage.getItem('aida-custom-theme'));
                if (customTheme) {
                    THEMES.custom.primary = customTheme.primary || THEMES.custom.primary;
                    THEMES.custom.accent = customTheme.accent || THEMES.custom.accent;
                    THEMES.custom.body.background = customTheme.bodyBg || THEMES.custom.body.background;
                    THEMES.custom.body.text = customTheme.bodyText || THEMES.custom.body.text;
                    THEMES.custom.chatArea.userMessage.background = customTheme.userMsgBg || THEMES.custom.chatArea.userMessage.background;
                }
            } catch (e) {
                console.warn('Error loading custom theme', e);
            }
        }
    }, [theme]);

    const selectedThemeObj = Object.values(THEMES).find((t) => t.id === theme) || THEMES.coral;
    const baseTheme = ['dark', 'azure'].includes(theme) ||
        (theme === 'custom' && selectedThemeObj.body.background.match(/#([0-9a-f]{2}){1,2}/i) &&
            parseInt(selectedThemeObj.body.background.slice(1), 16) < 0x808080)
        ? 'dark' : 'light';

    useEffect(() => {
        if (loadMessagesForSession) loadMessagesForSession(currentSessionId);
    }, [currentSessionId, loadMessagesForSession]);

    // Slides for the header info display (cost, tokens, later ads)
    const credits = useCredits(user?.id, lastCost);
    const infoSlides = useInfoSlides({ messages, credits });

    // --- Attachment navigation (prev/next through messages with attachments) ---
    const [scrollToMessageId, setScrollToMessageId] = useState(null);
    const clearScrollTarget = useCallback(() => setScrollToMessageId(null), []);

    // User messages carrying at least one attachment, oldest first. The tray
    // counts as the position after the last one.
    const messagesWithAttachments = useMemo(
        () => messages.filter((m) => m.sender === 'user'
            && ((m.attachments?.length || 0) + (m.images?.length || 0) > 0)),
        [messages]
    );

    const handleViewAttachments = useCallback((message) => {
        setViewingMessageAttachments(message);
        setScrollToMessageId(message.id);
    }, []);

    const attachmentNavIndex = viewingMessageAttachments
        ? messagesWithAttachments.findIndex((m) => m.id === viewingMessageAttachments.id)
        : messagesWithAttachments.length;

    const attachmentNavLabel = viewingMessageAttachments
        ? ((viewingMessageAttachments.text || '').trim().replace(/\s+/g, ' ').slice(0, 60) || t('attachments.attachmentsOnly'))
        : t('attachments.currentMessage');

    const handleNavigateAttachments = useCallback((direction) => {
        const list = messagesWithAttachments;
        if (list.length === 0) return;
        const current = viewingMessageAttachments
            ? list.findIndex((m) => m.id === viewingMessageAttachments.id)
            : list.length;
        const next = current + direction;
        if (next < 0 || next > list.length) return;
        if (next === list.length) {
            // Past the newest message lands back on the current tray.
            setViewingMessageAttachments(null);
            const lastMessage = messages[messages.length - 1];
            if (lastMessage) setScrollToMessageId(lastMessage.id);
        } else {
            handleViewAttachments(list[next]);
        }
    }, [messagesWithAttachments, viewingMessageAttachments, messages, handleViewAttachments]);

    const handleRemoveAttachmentFromMessage = useCallback((messageId, attachmentId) => {
        setMessages((prevMessages) =>
            prevMessages.map((msg) => {
                if (msg.id === messageId) {
                    const updatedAttachments = (msg.attachments || []).filter((att) => att.id !== attachmentId);
                    const updatedImages = (msg.images || []).filter((img) => img.id !== attachmentId);
                    return { ...msg, attachments: updatedAttachments, images: updatedImages };
                }
                return msg;
            })
        );
        setViewingMessageAttachments((prevViewingMsg) => {
            if (prevViewingMsg && prevViewingMsg.id === messageId) {
                const updatedAttachments = (prevViewingMsg.attachments || []).filter((att) => att.id !== attachmentId);
                return { ...prevViewingMsg, attachments: updatedAttachments };
            }
            return prevViewingMsg;
        });
    }, [setMessages]);

    const handleClearMessageAttachments = useCallback(() => {
        if (!viewingMessageAttachments) return;
        const messageId = viewingMessageAttachments.id;
        setMessages((prevMessages) => prevMessages.map((msg) => (
            msg.id === messageId ? { ...msg, attachments: [], images: [] } : msg
        )));
        setViewingMessageAttachments(null);
    }, [viewingMessageAttachments, setMessages]);

    const handleStartEdit = useCallback((message) => {
        setEditingMessageId(message.id);
        setEditDraft(message.text || '');
    }, []);

    const handleCancelEdit = useCallback(() => {
        setEditingMessageId(null);
        setEditDraft('');
    }, []);

    const handleSaveEdit = useCallback(() => {
        if (!editingMessageId) return;
        setMessages((prevMessages) => {
            const updatedMessages = prevMessages.map((msg) =>
                msg.id === editingMessageId ? { ...msg, text: editDraft } : msg
            );
            if (historyEnabled && currentSessionId) updateCurrentSession(updatedMessages);
            return updatedMessages;
        });
        setEditingMessageId(null);
        setEditDraft('');
    }, [editingMessageId, editDraft, currentSessionId, updateCurrentSession, setMessages, historyEnabled]);

    const handleDeleteMessage = useCallback((messageId) => {
        setMessages((prevMessages) => {
            const updatedMessages = prevMessages.filter((msg) => msg.id !== messageId);
            if (historyEnabled && currentSessionId) updateCurrentSession(updatedMessages);
            return updatedMessages;
        });
    }, [setMessages, currentSessionId, updateCurrentSession, historyEnabled]);

    const handleOpenEmbed = useCallback((url) => {
        setEmbedUrl(url);
    }, []);

    // Greeting is now a single translated string (widget.greeting). The
    // previous per-language map is gone; adding a language is a JSON file.
    const getLocalizedGreeting = () => t('widget.greeting');

    const toggleChat = useCallback(() => {
        if (isOpen) {
            cancelAutoSendTimer();
            cancelAutoRecordTimer();
            if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
        } else if (messages.length === 0) {
            setMessages([{ id: `bot-${Date.now()}`, text: getLocalizedGreeting(), sender: 'bot' }]);
        }
        toggleChatVisibility();
    }, [isOpen, messages.length, t, stopStreaming, toggleChatVisibility, setMessages, cancelAutoSendTimer, cancelAutoRecordTimer]);

    useEffect(() => {
        const handler = (e) => {
            const { chatId } = e.detail || {};
            if (!chatId || !historyEnabled) return;
            setCurrentSessionId(chatId);
            if (!isOpen) toggleChatVisibility();
        };
        window.addEventListener('aida-open-chat', handler);
        return () => window.removeEventListener('aida-open-chat', handler);
    }, [isOpen, setCurrentSessionId, toggleChatVisibility, historyEnabled]);

    // The host page (model explorer "Use model" button) asks the widget to
    // switch models. Payload is a model id string or a normalized model object.
    useEffect(() => {
        const handler = (e) => {
            let { model } = e.detail || {};
            if (!model) return;

            if (typeof model === 'string') {
                handleSetSelectedModel(model);
                return;
            }

            // Tolerate raw backend objects that use id instead of value.
            if (!model.value && model.id) model = { ...model, id: undefined, value: model.id };
            if (!model.value) return;

            // Transcription models go to the audio selector.
            const inputs = String(model.modality || '').split('->')[0] || '';
            const isAudio = model.category === 'audio'
                || inputs.split('+').map((t) => t.trim()).includes('audio');
            if (isAudio) {
                handleSetSelectedAudioModel(model);
            } else {
                handleSetSelectedModel(model);
            }
        };
        window.addEventListener('aida-select-model', handler);
        return () => window.removeEventListener('aida-select-model', handler);
    }, [handleSetSelectedModel, handleSetSelectedAudioModel]);

    const resetChat = () => {
        saveCurrentChatToHistory();
        setMessages([]);
        setCurrentSessionId(null);
        clearAttachments();
    };

    const handleRecordButtonClick = useCallback(() => {
        if (isLoading) return;
        cancelAutoRecordTimer();
        isRecording ? stopRecording() : startRecording();
    }, [isRecording, isLoading, stopRecording, startRecording, cancelAutoRecordTimer]);

    /**
     * Shared engine for retry and regenerate: re-sends an existing user
     * message with current settings and a fresh bot placeholder. Callers
     * differ only in how they locate the user message.
     */
    const rerunResponse = useCallback((userMessageId) => {
        if (isLoading) return;
        const userIndex = messages.findIndex((m) => m.id === userMessageId);
        if (userIndex === -1) return;

        const userMessage = { ...messages[userIndex], ...buildRequestMeta() };
        const previousHistory = messages.slice(0, userIndex);
        const historyForPayload = [...previousHistory, userMessage];
        const botMessageId = `bot-${Date.now()}`;
        const nextMessages = [...previousHistory, userMessage, { id: botMessageId, sender: 'bot', text: '' }];

        const perform = (stripTypes) => {
            setMessages(nextMessages);
            if (historyEnabled && currentSessionId) updateCurrentSession(nextMessages);
            streamResponse({ userMessage, botMessageId, historyForPayload, sessionId: currentSessionId, contextLimit, stripAttachmentTypes: stripTypes });
        };

        const windowedHistory = typeof contextLimit === 'number' && contextLimit > 0
            ? historyForPayload.slice(-contextLimit)
            : historyForPayload;
        if (!gateAttachments(windowedHistory, [], '', (mismatch) => perform(mismatch.stripTypes))) return;
        perform(null);
    }, [isLoading, messages, buildRequestMeta, setMessages, historyEnabled, currentSessionId, updateCurrentSession, streamResponse, contextLimit, gateAttachments]);

    // Retry: walk back from the bot message to the user message that prompted it.
    const handleRetry = useCallback((botMessageId) => {
        const botIndex = messages.findIndex((m) => m.id === botMessageId);
        if (botIndex === -1) return;
        for (let i = botIndex - 1; i >= 0; i--) {
            const candidate = messages[i];
            if (candidate.sender === 'user' && (candidate.text || candidate.attachments?.length > 0)) {
                rerunResponse(candidate.id);
                return;
            }
        }
    }, [messages, rerunResponse]);

    const currentSessionTitle = currentSession?.title || "New Chat";

    useEffect(() => {
        if (isOpen) {
            document.title = currentSessionTitle && currentSessionTitle !== "New Chat"
                ? t('widget.documentTitleWithSession', { title: currentSessionTitle })
                : t('widget.documentTitle');
        }
        return () => { document.title = t('widget.documentTitle'); };
    }, [currentSessionTitle, isOpen, t]);

    const handleRenameCurrentSession = useCallback((newTitle) => {
        if (historyEnabled && currentSessionId && historyHandlers.onRename) {
            historyHandlers.onRename(currentSessionId, newTitle);
        }
    }, [historyEnabled, currentSessionId, historyHandlers]);

    useEffect(() => { if (isOpen && !isLoading) inputRef.current?.focus(); }, [isOpen, isLoading]);
    useEffect(() => { const handleResize = () => setIsMobileViewport(window.innerWidth <= 768); window.addEventListener('resize', handleResize); return () => window.removeEventListener('resize', handleResize); }, []);

    const containerClasses = `flex flex-col relative aida-widget-shell ${isClosing ? 'animate-collapse-chat' : 'animate-expand-chat'} ${isResizing ? 'aida-widget-shell--active' : ''} border-l ${isFullscreen ? 'w-full h-full aida-widget-shell--fullscreen' : 'h-full aida-widget-shell--docked'}`;

    // Videos in the pending batch that exceed the stability threshold; drives
    // the red warning in the conversion dialog.
    const oversizedVideos = (pendingMediaFiles || []).filter(
        (file) => isVideoFile(file) && file.size > LARGE_MEDIA_BYTES
    );

    return (
        <div className="aida-scope" dir={siteLanguage === 'ar' ? 'rtl' : 'ltr'} lang={siteLanguage}>
            <style>{`
                .aida-scope {
                    --aida-primary: ${selectedThemeObj.primary};
                    --aida-accent: ${selectedThemeObj.accent};
                    --aida-header-bg: ${selectedThemeObj.header.background};
                    --aida-header-text: ${selectedThemeObj.header.text};
                    --aida-header-border: ${selectedThemeObj.header.border};
                    --aida-body-bg: ${selectedThemeObj.body.background};
                    --aida-body-text: ${selectedThemeObj.body.text};
                    --aida-chat-bg: ${selectedThemeObj.chatArea.background};
                    --aida-user-msg-bg: ${selectedThemeObj.chatArea.userMessage.background};
                    --aida-user-msg-text: ${selectedThemeObj.chatArea.userMessage.text};
                    --aida-bot-msg-bg: ${selectedThemeObj.chatArea.botMessage.background};
                    --aida-bot-msg-text: ${selectedThemeObj.chatArea.botMessage.text};
                    --aida-input-container: ${selectedThemeObj.inputArea.container};
                    --aida-input-bg: ${selectedThemeObj.inputArea.background};
                    --aida-input-border: ${selectedThemeObj.inputArea.border};
                    --aida-input-text: ${selectedThemeObj.inputArea.text};
                    --aida-input-placeholder: ${selectedThemeObj.inputArea.placeholder};
                    --aida-card-bg: ${selectedThemeObj.card.background};
                    --aida-card-border: ${selectedThemeObj.card.border};
                    --aida-code-bg: ${selectedThemeObj.code.background};
                    --aida-code-inline-bg: ${selectedThemeObj.code.inline};
                    --aida-code-text: ${selectedThemeObj.code.text};
                }
            `}</style>

            {!isOpen && (
                <div className="aida-widget-launcher fixed z-50">
                    <button onClick={toggleChat} className="bg-gray-900 text-white rounded-lg p-2 flex">
                        <div className="compact-lcd"><SevenSegmentDisplay text={displayText} className="animate-lcd-pulse" /></div>
                    </button>
                </div>
            )}
            <div
                aria-hidden={!isOpen}
                style={{ display: isOpen ? 'flex' : 'none' }}
                className={`aida-widget-viewport z-50 ${isFullscreen ? 'aida-widget-viewport--fullscreen' : 'aida-widget-viewport--docked'}`}
            >
                <div ref={sidebarRef} data-theme={baseTheme} style={{ ...sidebarInlineStyle, backgroundColor: 'var(--aida-body-bg)', color: 'var(--aida-body-text)', borderColor: 'var(--aida-card-border)' }} className={containerClasses} {...dropZoneProps}>
                    {features.resizable && !isFullscreen && !isMobileViewport && <div {...resizeHandleProps} />}
                    {attachmentsEnabled && isDragOverWidget && (
                        <div className="absolute inset-0 z-[55] pointer-events-none flex items-center justify-center px-4">
                            <div className={`pointer-events-none flex max-w-sm flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-5 text-sm font-medium ${baseTheme === 'dark' ? 'border-pink-400/80 bg-gray-900/80 text-pink-100' : 'border-pink-500/60 bg-white/80 text-pink-600'}`}>
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" strokeWidth="1.5" className="h-10 w-10" fill="none" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m.75 12 3 3m0 0 3-3m-3 3v-6m-1.5-9H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                                </svg>
                                <span>{t('widget.dropZone')}</span>
                            </div>
                        </div>
                    )}
                    <ChatHeader
                        displayText={displayText}
                        lastCost={lastCost}
                        userId={user?.id}
                        paymentLinkConfig={features.paymentLink}
                        resetChat={resetChat}
                        toggleFullscreen={() => setIsFullscreen((p) => !p)}
                        showFullscreenToggle={!isMobileViewport}
                        isMobileViewport={isMobileViewport}
                        toggleChat={toggleChat}
                        theme={baseTheme}
                        onOpenAppearance={() => setIsAppearanceModalOpen(true)}
                        onToggleHistory={historyUrl ? handleOpenHistory : undefined}
                        onShare={messages.length > 0 ? () => {
                            setSessionToShare({ messages, title: currentSessionTitle });
                            openShareModal();
                        } : undefined}
                        onDisplayClick={features.customInstructions ? openPromptModal : undefined}
                        sessionTitle={currentSessionTitle}
                        onRenameSession={historyEnabled ? handleRenameCurrentSession : undefined}
                        isSessionActive={historyEnabled ? Boolean(currentSessionId) : false}
                        currentSessionId={currentSessionId}
                        projects={historyEnabled ? projects : []}
                        sessionTagIds={historyEnabled ? currentSession?.tagIds || [] : []}
                        onCreateProject={historyEnabled ? historyHandlers.onCreateProject : undefined}
                        onAssignChatToProject={historyEnabled ? historyHandlers.onAssignChatToProject : undefined}
                        onRemoveChatFromProject={historyEnabled ? historyHandlers.onRemoveChatFromProject : undefined}
                        onUpdateProjectAppearance={historyEnabled ? historyHandlers.onUpdateProjectAppearance : undefined}
                        infoSlides={infoSlides}
                    />
                    <ChatDisplay
                        messages={messages}
                        isLoading={isLoading}
                        liveReasoning={liveReasoning}
                        siteLanguage={siteLanguage}
                        theme={baseTheme}
                        editingMessageId={editingMessageId}
                        editDraft={editDraft}
                        setEditDraft={setEditDraft}
                        onStartEdit={handleStartEdit}
                        onCancelEdit={handleCancelEdit}
                        onSaveEdit={handleSaveEdit}
                        onImagePreview={setImagePreview}
                        onRetryBotMessage={features.retryMessage ? handleRetry : undefined}
                        onRegenerateResponse={features.retryMessage ? rerunResponse : undefined}
                        onViewAttachments={handleViewAttachments}
                        contextLimit={contextLimit}
                        onScrapeUrl={addUrlAttachment}
                        onEmbedUrl={handleOpenEmbed}
                        onDeleteMessage={handleDeleteMessage}
                        sessionCreatedAt={currentSession?.createdAt || currentSession?.created || null}
                        inputRef={inputRef}
                        inputSelectionRef={inputSelectionRef}
                        scrollToMessageId={scrollToMessageId}
                        onMessageScrolled={clearScrollTarget}
                    />
                    <MemoizedChatInput
                        handleSendMessage={stableHandleSendMessage}
                        handleRecordButtonClick={handleRecordButtonClick}
                        inputRef={inputRef}
                        inputSelectionRef={inputSelectionRef}
                        isLoading={isLoading}
                        isTranscribing={isTranscribing}
                        isConvertingMedia={isConvertingMedia}
                        isRecording={isRecording}
                        elapsedTime={elapsedTime}
                        siteLanguage={siteLanguage}
                        theme="dark"
                        autoSendCountdown={autoSendCountdown}
                        cancelAutoSendTimer={cancelAutoSendTimer}
                        setIsSendTimerPaused={setIsSendTimerPaused}
                        autoRecordCountdown={autoRecordCountdown}
                        cancelAutoRecordTimer={cancelAutoRecordTimer}
                        setIsRecordTimerPaused={setIsRecordTimerPaused}
                        selectedModel={selectedModel?.value}
                        setSelectedModel={handleSetSelectedModel}
                        availableModels={availableModels}
                        reasoningEfforts={reasoningEfforts}
                        reasoningEffort={activeReasoningEffort}
                        defaultReasoningEffort={defaultReasoningEffort}
                        isReasoningDefault={reasoningEffort === null}
                        setReasoningEffort={setReasoningEffort}
                        selectedAudioModel={selectedAudioModel?.value}
                        setSelectedAudioModel={handleSetSelectedAudioModel}
                        availableAudioModels={availableAudioModels}
                        translations={translations}
                        attachmentCount={attachments.length}
                        onOpenAttachments={openAttachmentModal}
                        isWebSearchEnabled={isWebSearchEnabled}
                        setIsWebSearchEnabled={setIsWebSearchEnabled}
                        onStopStreaming={stopStreaming}
                        features={features}
                        recordings={recordings}
                        retryTranscription={retryTranscription}
                        removeRecording={removeRecording}
                        removeMediaRecording={removeMediaRecording}
                        retryMediaConversion={retryMediaConversion}
                        isNearingTimeLimit={isNearingTimeLimit}
                        onAddImages={addImageAttachments}
                        contextLimit={contextLimit}
                        setContextLimit={setContextLimit}
                        onScrapeUrl={addUrlAttachment}
                        onEmbedUrl={handleOpenEmbed}
                        onSearchModels={handleSearchModels}
                        isSearchingModels={isSearchingModels}
                        searchedModels={searchedModels}
                        recentModelValues={recentModelValues}
                        onModelSelected={addRecentModel}
                        onOpenModelPage={handleOpenModelPage}
                        ollamaModels={ollama.models}
                        ollamaStatus={ollama.status}
                        chromeModels={chromeAI.chatModels}
                        chromeAudioModels={chromeAI.audioModels}
                        isLocalModelsModalOpen={isLocalModelsModalOpen}
                        modelMenuTrigger={modelMenuTrigger}
                        onOllamaRefresh={() => ollama.fetchModels()}
                        onOpenOllamaSettings={() => { setLocalModelsTab('ollama'); setIsLocalModelsModalOpen(true); }}
                        onOpenChromeAISettings={() => { setLocalModelsTab('chrome'); setIsLocalModelsModalOpen(true); }}
                    />
                    <AppearanceModal
                        isOpen={isAppearanceModalOpen}
                        onClose={() => setIsAppearanceModalOpen(false)}
                        currentTheme={theme}
                        onSelectTheme={setTheme}
                        textSize={textSize}
                        onChangeTextSize={setTextSize}
                    />
                </div>
            </div>

            {isPromptModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-center justify-center">
                    <div className="absolute inset-0 bg-black/50" onClick={closePromptModal}></div>
                    <div className={`relative z-10 w-11/12 max-w-md rounded-xl shadow-2xl p-5 ${baseTheme === 'dark' ? 'bg-slate-900 border-white/10 text-gray-100' : 'bg-white border-gray-200 text-gray-900'}`}>
                        <h2 className="text-lg font-semibold">{t('widget.customInstructions.title')}</h2>
                        <p className={`text-sm mt-1 ${baseTheme === 'dark' ? 'text-gray-400' : 'text-gray-500'}`}>{t('widget.customInstructions.description')}</p>
                        <textarea
                            value={promptDraft}
                            onChange={(e) => setPromptDraft(e.target.value)}
                            onFocus={() => setPromptDraft(customPrompt)}
                            className={`w-full min-h-[140px] mt-4 p-3 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 ${baseTheme === 'dark' ? 'bg-slate-950 border-white/10' : 'bg-white border-gray-300'}`}
                            placeholder={t('widget.customInstructions.placeholder')}
                        />
                        <div className="mt-4 flex justify-end space-x-2">
                            <button type="button" onClick={closePromptModal} className={`px-4 py-2 text-sm rounded-lg ${baseTheme === 'dark' ? 'text-gray-400 hover:text-gray-200' : 'text-gray-500 hover:text-gray-700'}`}>{t('common.cancel')}</button>
                            <button
                                type="button"
                                onClick={() => { setCustomPrompt(promptDraft.trim()); localStorage.setItem('aida-widget-prompt', promptDraft.trim()); closePromptModal(); }}
                                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500"
                            >
                                {t('common.save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <AttachmentModal
                isOpen={isAttachmentModalOpen || !!viewingMessageAttachments}
                onClose={() => {
                    closeAttachmentModal();
                    setViewingMessageAttachments(null);
                }}
                attachments={viewingMessageAttachments ? viewingMessageAttachments.attachments : attachments}
                onAddImages={viewingMessageAttachments ? undefined : addImageAttachments}
                onAddPdfs={viewingMessageAttachments ? undefined : addPdfAttachments}
                onAddText={viewingMessageAttachments ? undefined : addTextAttachment}
                onAddFolder={viewingMessageAttachments ? undefined : addFolderAttachments}
                onAddUrl={viewingMessageAttachments ? undefined : addUrlAttachment}
                onAddMedia={viewingMessageAttachments ? undefined : handleAddMediaFromModal}
                onReadPage={viewingMessageAttachments || !features.getPageContext ? undefined : handleReadPage}
                isReadingPage={isReadingPage}
                onRemove={viewingMessageAttachments
                    ? (attachmentId) => handleRemoveAttachmentFromMessage(viewingMessageAttachments.id, attachmentId)
                    : removeAttachment}
                onClearAll={viewingMessageAttachments ? handleClearMessageAttachments : clearAttachments}
                onImagePreview={setImagePreview}
                theme={baseTheme}
                isReadOnly={!!viewingMessageAttachments}
                navTotal={messagesWithAttachments.length}
                navIndex={attachmentNavIndex}
                navLabel={attachmentNavLabel}
                onNavigate={handleNavigateAttachments}
            />

            {imagePreview && (
                <div className="fixed inset-0 z-[65] flex items-center justify-center" onClick={() => setImagePreview(null)}>
                    <div className="absolute inset-0 bg-black/80" />
                    <div className="relative z-10 max-w-4xl max-h-[90vh] w-full px-6">
                        <button type="button" onClick={() => setImagePreview(null)} className="absolute -top-8 right-2 text-white/80 hover:text-white p-2">✕</button>
                        <img src={imagePreview.src} alt={imagePreview.name || 'uploaded'} className="w-full h-auto max-h-[85vh] object-contain rounded-lg" />
                    </div>
                </div>
            )}

            <EmbedModal
                isOpen={!!embedUrl}
                url={embedUrl}
                onClose={() => setEmbedUrl(null)}
                theme={baseTheme}
            />

            <ShareModal
                isOpen={isShareModalOpen}
                onClose={() => {
                    closeShareModal();
                    setTimeout(() => setSessionToShare(null), 300);
                }}
                messages={sessionToShare ? sessionToShare.messages : messages}
                sessionTitle={sessionToShare ? sessionToShare.title : currentSessionTitle}
                theme={baseTheme}
            />

            <LocalModelsModal
                isOpen={isLocalModelsModalOpen}
                onClose={() => setIsLocalModelsModalOpen(false)}
                activeTab={localModelsTab}
                onTabChange={setLocalModelsTab}
                ollama={ollama}
                chromeAI={chromeAI}
                theme={baseTheme}
            />

            <AttachmentMismatchModal
                isOpen={Boolean(pendingMismatch)}
                onClose={handleMismatchDismiss}
                unsupportedAttachments={[
                    ...(pendingMismatch?.trayItems || []),
                    ...(pendingMismatch?.historyItems || []),
                ]}
                modelLabel={resolvedSelectedModel?.label || selectedModel?.value || 'This model'}
                canSendWithout={canSendWithoutMismatch}
                onSendWithout={handleMismatchSendWithout}
                onChangeModel={features.modelSelection ? handleMismatchChangeModel : undefined}
                theme={baseTheme}
            />

            {pendingMediaFiles && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center px-4" role="dialog" aria-modal="true" aria-label={t('widget.mediaConversion.singleTitle')}>
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setPendingMediaFiles(null)} />
                    <div className={`relative z-10 w-full max-w-sm rounded-2xl shadow-2xl border p-5 ${baseTheme === 'dark' ? 'bg-gray-900 border-gray-700/80 text-gray-100' : 'bg-white border-gray-200 text-gray-900'}`}>
                        <h3 className="text-sm font-semibold mb-2">
                            {pendingMediaFiles.length === 1
                                ? t('widget.mediaConversion.singleTitle')
                                : t('widget.mediaConversion.multiTitle', { count: pendingMediaFiles.length })}
                        </h3>
                        <p className={`text-sm leading-relaxed mb-2 ${baseTheme === 'dark' ? 'text-gray-300' : 'text-gray-600'}`}>
                            {pendingMediaFiles.length === 1
                                ? t('widget.mediaConversion.singleBody', { name: pendingMediaFiles[0].name })
                                : t('widget.mediaConversion.multiBody', { summary: describePendingMedia(pendingMediaFiles, t) })}
                        </p>
                        <p className={`text-xs leading-relaxed ${baseTheme === 'dark' ? 'text-gray-500' : 'text-gray-400'}`}>
                            {t('widget.mediaConversion.localNote')}
                        </p>
                        {oversizedVideos.length > 0 && (
                            <div className={`mt-2 flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-relaxed ${baseTheme === 'dark' ? 'bg-red-500/10 border-red-500/30 text-red-300' : 'bg-red-50 border-red-200 text-red-600'}`}>
                                <HiExclamationTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                <div className="space-y-1">
                                    {oversizedVideos.map((file) => (
                                        <p key={file.name}>
                                            <span className="font-semibold">"{file.name}"</span> is{' '}
                                            {Math.round(file.size / (1024 * 1024))} MB. Converting a video this
                                            large runs entirely in this browser tab and can destabilize or
                                            crash it.
                                        </p>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="mt-4 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setPendingMediaFiles(null)}
                                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${baseTheme === 'dark' ? 'border-gray-700 hover:bg-gray-800 text-gray-200' : 'border-gray-200 hover:bg-gray-50 text-gray-700'}`}
                            >
                                {t('common.cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmMediaConversion}
                                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-brand-coral hover:bg-brand-coral/90 text-white transition-colors shadow-sm"
                            >
                                {t('widget.mediaConversion.confirm')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <ErrorModal isOpen={!!apiError} onClose={clearApiError} error={apiError} userEmail={user?.email} theme={baseTheme} />
        </div>
    );
};

export default AidaWidget;