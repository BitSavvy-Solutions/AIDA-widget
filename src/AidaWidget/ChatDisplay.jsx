/* src/AidaWidget/ChatDisplay.jsx */
import React, { memo, useEffect, useRef, useState, useMemo, useCallback, useLayoutEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    HiSpeakerWave, HiPlay, HiPause, HiPaperClip, HiChevronDown, HiChevronUp,
    HiClipboard, HiCheck, HiPencilSquare, HiInformationCircle, HiTrash,
    HiExclamationTriangle, HiArrowDown, HiArrowUp, HiChatBubbleLeftRight
} from 'react-icons/hi2';
import ReasoningDisplay from './ReasoningDisplay';
import ShikiHighlighter, { isInlineCode } from 'react-shiki';
import LinkPopover from './LinkPopover';
import { useAppTranslation } from './i18n/hooks/useAppTranslation';

const MemoizedMarkdown = memo(({ content, components }) => (
    <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={components}
    >
        {content.replace(/<br\s*\/?>(?=\s*)/gi, '  \n')}
    </ReactMarkdown>
));


// --- 1. SIMPLIFIED HOOK: Handles the typing logic ---
const useSmoothTyping = (targetText, isActive) => {
    const [displayedText, setDisplayedText] = useState('');

    useEffect(() => {
        if (!isActive) {
            setDisplayedText(targetText);
            return;
        }

        let animationFrameId;

        const animate = () => {
            setDisplayedText((prev) => {
                if (prev.length >= targetText.length) return prev;
                const distance = targetText.length - prev.length;
                const speed = Math.max(1, Math.floor(distance / 10));
                return targetText.slice(0, prev.length + speed);
            });
            animationFrameId = requestAnimationFrame(animate);
        };

        animationFrameId = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(animationFrameId);
    }, [targetText, isActive]);

    return displayedText;
};

// --- 2. Helper Component ---
const SmoothMessage = ({ text, isStreaming, components }) => {
    const typedText = useSmoothTyping(text, isStreaming);

    return (
        <div className={isStreaming ? "streaming-active" : ""}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
                {String(typedText).replace(/<br\s*\/?>(?=\s*)/gi, '  \n')}
            </ReactMarkdown>
        </div>
    );
};

const SUPPORTED_LANGUAGES = new Set([
    'javascript', 'js', 'jsx', 'typescript', 'ts', 'tsx',
    'json', 'jsonc', 'html', 'css', 'scss', 'less',
    'python', 'py', 'bash', 'sh', 'shell', 'zsh',
    'markdown', 'md', 'yaml', 'yml', 'xml', 'svg',
    'sql', 'java', 'c', 'cpp', 'c++', 'c#', 'cs', 'csharp',
    'go', 'rust', 'php', 'ruby', 'rb', 'lua',
    'docker', 'dockerfile', 'makefile', 'ini', 'toml',
    'diff', 'text', 'txt'
]);

const CodeBlock = ({ className, children, node, ...props }) => {
    const { t } = useAppTranslation('AIDA');
    const isInline = node ? isInlineCode(node) : !String(children).includes('\n');

    if (isInline) {
        return <code className={className} {...props}>{children}</code>;
    }

    const [copied, setCopied] = useState(false);
    const code = String(children).replace(/\n$/, '');

    const lineCount = code.split('\n').length;
    const COLLAPSE_THRESHOLD = 15;
    const isLongCode = lineCount > COLLAPSE_THRESHOLD;
    const [isCollapsed, setIsCollapsed] = useState(isLongCode);

    useEffect(() => {
        if (isLongCode) {
            setIsCollapsed(true);
        } else {
            setIsCollapsed(false);
        }
    }, [isLongCode]);

    const onCopy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
        } catch (_) { }
    };

    const rawFilename = className ? className.replace('language-', '') : '';

    const getLangFromFilename = (filename) => {
        if (!filename) return 'text';
        const parts = filename.split('.');
        const lang = parts.length > 1 ? parts[parts.length - 1] : filename;
        return lang ? lang.toLowerCase() : 'text';
    };

    const rawLang = getLangFromFilename(rawFilename);

    const languageMap = {
        js: 'jsx',
        javascript: 'jsx',
        ts: 'tsx',
        typescript: 'tsx',
    };

    let language = languageMap[rawLang] || rawLang;

    if (!SUPPORTED_LANGUAGES.has(language)) {
        if (code.trim().startsWith('{') || code.trim().startsWith('[')) {
            language = 'json';
        } else {
            language = 'text';
        }
    }

    return (
        <div className="relative group my-4 rounded-lg border border-white/10 bg-[#1e1e1e] overflow-hidden shadow-sm">
            <div className="flex items-center justify-between px-4 py-2 bg-[#2d2d2d] border-b border-white/5">
                <span className="text-xs text-gray-400 font-mono truncate mr-4">
                    {rawFilename || language}
                </span>
                <button
                    type="button"
                    onClick={onCopy}
                    aria-label={t('chat.display.copyCode')}
                    className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-white transition-colors"
                >
                    {copied ? (
                        <>
                            <HiCheck className="w-3.5 h-3.5 text-green-400" />
                            <span className="text-green-400">{t('common.copied')}</span>
                        </>
                    ) : (
                        <>
                            <HiClipboard className="w-3.5 h-3.5" />
                            <span>{t('common.copy')}</span>
                        </>
                    )}
                </button>
            </div>
            <div className={`relative transition-all duration-300 ease-in-out ${isCollapsed ? 'max-h-[320px] overflow-hidden' : ''}`}>
                <ShikiHighlighter
                    language={language}
                    theme="github-dark"
                    addDefaultStyles={false}
                    showLanguage={false}
                    {...props}
                >
                    {code}
                </ShikiHighlighter>
                {isCollapsed && (
                    <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#1e1e1e] to-transparent pointer-events-none z-10" />
                )}
            </div>
            {isLongCode && (
                <button
                    type="button"
                    onClick={() => setIsCollapsed(!isCollapsed)}
                    className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors border-t border-white/5 bg-[#1e1e1e] relative z-20"
                >
                    {isCollapsed ? (
                        <>
                            <HiChevronDown className="w-4 h-4" />
                            <span>{t('chat.display.showMoreLines', { count: lineCount - COLLAPSE_THRESHOLD })}</span>
                        </>
                    ) : (
                        <>
                            <HiChevronUp className="w-4 h-4" />
                            <span>{t('chat.display.collapseCode')}</span>
                        </>
                    )}
                </button>
            )}
        </div>
    );
};

const cleanTextForSpeech = (text) => {
    if (!text) return '';
    const EMOJI_REGEX = /([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g;
    return text.replace(EMOJI_REGEX, '').replace(/\s+/g, ' ').trim();
};

// ------------------------------------------------------------------------------
// Response metadata info popover
// ------------------------------------------------------------------------------
const formatCost = (cost) => {
    if (!cost || cost <= 0) return null;
    if (cost < 0.001) return `$${cost.toFixed(6)}`;
    if (cost < 0.01) return `$${cost.toFixed(5)}`;
    return `$${cost.toFixed(4)}`;
};

// Tries to parse a timestamp coming from either a message or the parent session.
// The stored session in production is a JSON doc with `created`, and the local
// dev adapter uses `createdAt`, so we accept a few naming variants.
const resolveTimestamp = (raw) => {
    if (!raw) return null;
    if (typeof raw === 'number') {
        const d = new Date(raw);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof raw === 'string') {
        const d = new Date(raw);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
};

const MessageInfoPopover = ({ meta, theme, createdAt }) => {
    const { t } = useAppTranslation('AIDA');
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef(null);
    const isDark = theme === 'dark';

    useEffect(() => {
        if (!isOpen) return;
        const handleClick = (e) => {
            if (!containerRef.current?.contains(e.target)) setIsOpen(false);
        };
        const handleKey = (e) => { if (e.key === 'Escape') setIsOpen(false); };
        document.addEventListener('mousedown', handleClick);
        window.addEventListener('keydown', handleKey);
        return () => {
            document.removeEventListener('mousedown', handleClick);
            window.removeEventListener('keydown', handleKey);
        };
    }, [isOpen]);

    const sentAt = resolveTimestamp(createdAt);

    if (!meta && !sentAt) return null;

    const rawModel = meta?.model || '';
    const modelDisplay = rawModel.replace(':online', '').replace(/^ollama:/, '').split('/').pop() || null;
    const isWebSearch = meta?.webSearchEnabled || rawModel.includes(':online');

    const tu = meta?.tokenUsage;
    const hasTokens = tu && ((tu.total_tokens ?? 0) > 0 || (tu.input_tokens ?? 0) > 0);
    const reasoningTokens = tu?.output_token_details?.reasoning ?? 0;
    const costDisplay = formatCost(meta?.cost);

    const hasAnything = modelDisplay || hasTokens || costDisplay || isWebSearch || sentAt;
    if (!hasAnything) return null;

    return (
        <div className="relative" ref={containerRef}>
            <button
                type="button"
                onClick={() => setIsOpen(p => !p)}
                className={`transition-colors p-1 ${isWebSearch
                    ? 'text-blue-400 hover:text-blue-300'
                    : 'opacity-50 hover:opacity-100'
                    }`}
                title={isWebSearch ? t('chat.display.responseInfoWebTitle') : t('chat.display.responseInfoTitle')}
                aria-label={t('chat.display.viewResponseMeta')}
                aria-expanded={isOpen}
            >
                <HiInformationCircle className="w-4 h-4" />
            </button>

            {isOpen && (
                <div
                    className={`absolute z-50 bottom-full mb-2 left-0 min-w-[210px] rounded-xl shadow-2xl border p-3 text-xs ${isDark
                        ? 'bg-gray-800 border-gray-700 text-gray-200'
                        : 'bg-white border-gray-200 text-gray-700'
                        }`}
                    role="tooltip"
                    aria-label={t('chat.display.responseInfo')}
                >
                    <p className={`text-[10px] uppercase tracking-wider font-semibold mb-2.5 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                        {t('chat.display.responseInfo')}
                    </p>

                    {sentAt && (
                        <div className="mb-2 font-mono text-xs">
                            {/* Example output: "October 20, 2026, 9:21" */}
                            {sentAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                            ,{' '}
                            {sentAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: false })}
                        </div>
                    )}
                    {(modelDisplay || hasTokens || costDisplay || isWebSearch) && (
                        <div className={`my-2.5 border-t ${isDark ? 'border-gray-700' : 'border-gray-100'}`} />
                    )}

                    {modelDisplay && (
                        <div className="flex items-center justify-between gap-3 mb-1.5">
                            <span className="opacity-60 shrink-0">{t('chat.display.model')}</span>
                            <span
                                className="font-mono font-medium truncate text-right max-w-[130px]"
                                title={rawModel.replace(':online', '')}
                            >
                                {modelDisplay}
                            </span>
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                        <span className="opacity-60">{t('chat.display.webSearch')}</span>
                        <span className={`font-medium ${isWebSearch
                            ? 'text-blue-400'
                            : (isDark ? 'text-gray-500' : 'text-gray-400')
                            }`}>
                            {isWebSearch ? t('chat.display.webSearchOn') : t('chat.display.webSearchOff')}
                        </span>
                    </div>

                    {hasTokens && (
                        <>
                            <div className={`my-2.5 border-t ${isDark ? 'border-gray-700' : 'border-gray-100'}`} />

                            {tu.input_tokens !== undefined && (
                                <div className="flex items-center justify-between gap-3 mb-1.5">
                                    <span className="opacity-60">{t('chat.display.inputTokens')}</span>
                                    <span className="font-mono">
                                        {tu.input_tokens.toLocaleString()}
                                        <span className="opacity-40"> {t('chat.display.tok')}</span>
                                    </span>
                                </div>
                            )}

                            {tu.output_tokens !== undefined && (
                                <div className="flex items-center justify-between gap-3 mb-1">
                                    <span className="opacity-60">{t('chat.display.outputTokens')}</span>
                                    <span className="font-mono">
                                        {tu.output_tokens.toLocaleString()}
                                        <span className="opacity-40"> {t('chat.display.tok')}</span>
                                    </span>
                                </div>
                            )}

                            {reasoningTokens > 0 && (
                                <div className="flex items-center justify-between gap-3 mb-1.5 pl-3">
                                    <span className="opacity-50 text-[10px]">{t('chat.display.reasoningTokens')}</span>
                                    <span className="font-mono text-purple-400">
                                        {reasoningTokens.toLocaleString()}
                                        <span className="opacity-40"> {t('chat.display.tok')}</span>
                                    </span>
                                </div>
                            )}

                            {tu.total_tokens !== undefined && (
                                <div className={`flex items-center justify-between gap-3 font-semibold pt-1.5 border-t ${isDark ? 'border-gray-700' : 'border-gray-100'}`}>
                                    <span className="opacity-80">{t('chat.display.totalTokens')}</span>
                                    <span className="font-mono">
                                        {tu.total_tokens.toLocaleString()}
                                        <span className="opacity-40 font-normal"> {t('chat.display.tok')}</span>
                                    </span>
                                </div>
                            )}
                        </>
                    )}

                    {costDisplay && (
                        <>
                            <div className={`my-2.5 border-t ${isDark ? 'border-gray-700' : 'border-gray-100'}`} />
                            <div className="flex items-center justify-between gap-3">
                                <span className="opacity-60">{t('chat.display.cost')}</span>
                                <span className="font-mono text-green-400">{costDisplay}</span>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};
// ------------------------------------------------------------------------------


const ChatDisplay = ({
    messages,
    siteLanguage,
    editingMessageId,
    editDraft,
    setEditDraft,
    onStartEdit,
    onCancelEdit,
    onSaveEdit,
    theme = 'dark',
    onImagePreview,
    onRetryBotMessage,
    onRegenerateResponse,
    isLoading = false,
    liveReasoning,
    onViewAttachments,
    contextLimit = 10,
    onScrapeUrl,
    onEmbedUrl,
    onDeleteMessage,
    sessionCreatedAt = null,
    inputRef,
    inputSelectionRef,
    scrollToMessageId,
    onMessageScrolled,

}) => {
    const { t } = useAppTranslation('AIDA');
    const [copiedId, setCopiedId] = useState(null);
    const containerRef = useRef(null);
    const messageBodyRefs = useRef(new Map());
    const messageRefs = useRef(new Map());
    const editInputRef = useRef(null);

    const [isAtBottom, setIsAtBottom] = useState(true);
    const [hasNewContent, setHasNewContent] = useState(false);
    const prevMessagesRef = useRef(messages);

    // --- NEW: previous-message scroll state ---
    const [messagesAboveCount, setMessagesAboveCount] = useState(0);

    // --- ChatGPT-style pinning -------------------------------------------------
    const [pinnedMessageId, setPinnedMessageId] = useState(null);
    const pinnedMessageIdRef = useRef(null);
    const spacerRef = useRef(null);
    const prevMessageCountRef = useRef(messages.length);
    const lastPinnedUserIdRef = useRef(null);

    // --- Text selection popover state ---
    const [selectionMenuOpen, setSelectionMenuOpen] = useState(false);
    const [selectionRect, setSelectionRect] = useState(null);
    const selectedTextRef = useRef('');
    const selectionAnchorRef = useRef(null);
    const isSelectingRef = useRef(false);

    useEffect(() => { pinnedMessageIdRef.current = pinnedMessageId; }, [pinnedMessageId]);

    const getRealContentBottom = useCallback(() => {
        const el = containerRef.current;
        if (!el) return 0;
        return el.scrollHeight - (spacerRef.current?.offsetHeight ?? 0);
    }, []);

    const checkAtBottom = useCallback(() => {
        const el = containerRef.current;
        if (!el) return;
        setIsAtBottom(getRealContentBottom() - el.scrollTop - el.clientHeight < 40);
    }, [getRealContentBottom]);

    const adjustSpacer = useCallback((messageId) => {
        const el = containerRef.current;
        const target = messageBodyRefs.current.get(messageId);
        const spacer = spacerRef.current;
        if (!el || !target || !spacer) return;
        const pinTop = el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top - 16;
        const realBottom = el.scrollHeight - spacer.offsetHeight;
        spacer.style.height = `${Math.max(0, el.clientHeight - (realBottom - pinTop))}px`;
    }, []);

    useEffect(() => {
        const prevCount = prevMessageCountRef.current;
        prevMessageCountRef.current = messages.length;
        if (messages.length < prevCount) {
            setPinnedMessageId(null);
            lastPinnedUserIdRef.current = null;
            return;
        }
        if (messages.length === prevCount || !isLoading) return;
        const lastUserMessage = messages.findLast((m) => m.sender === 'user');
        if (!lastUserMessage || lastUserMessage.id === lastPinnedUserIdRef.current) return;
        lastPinnedUserIdRef.current = lastUserMessage.id;
        setPinnedMessageId(lastUserMessage.id);
        requestAnimationFrame(() => {
            const el = containerRef.current;
            const target = messageBodyRefs.current.get(lastUserMessage.id);
            if (!el || !target) return;
            adjustSpacer(lastUserMessage.id);
            const pinTop = el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top - 16;
            el.scrollTo({ top: pinTop, behavior: 'smooth' });
        });
    }, [messages, isLoading, adjustSpacer]);

    useEffect(() => {
        if (pinnedMessageId) adjustSpacer(pinnedMessageId);
    }, [messages, pinnedMessageId, adjustSpacer]);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const observer = new ResizeObserver(() => {
            if (pinnedMessageIdRef.current) adjustSpacer(pinnedMessageIdRef.current);
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [adjustSpacer]);

    // Scrolls the chat to a message requested from outside (e.g. the
    // attachments modal switching to an earlier message).
    useEffect(() => {
        if (!scrollToMessageId) return;
        const el = messageRefs.current.get(scrollToMessageId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        onMessageScrolled?.();
    }, [scrollToMessageId, onMessageScrolled]);

    const computeVisibleBounds = useCallback(() => {
        const container = containerRef.current;
        if (!container || messages.length === 0) {
            setMessagesAboveCount(0);
            return;
        }

        const containerRect = container.getBoundingClientRect();
        const paddingTop = parseFloat(window.getComputedStyle(container).paddingTop) || 0;
        const contentTop = containerRect.top + paddingTop;

        let firstVisibleIndex = messages.length;

        for (let i = 0; i < messages.length; i++) {
            const el = messageRefs.current.get(messages[i].id);
            if (!el) continue;

            const rect = el.getBoundingClientRect();
            if (rect.bottom > contentTop + 2) {
                firstVisibleIndex = i;
                break;
            }
        }

        let userMessagesAbove = 0;
        for (let i = 0; i < firstVisibleIndex; i++) {
            if (messages[i].sender === 'user') {
                userMessagesAbove += 1;
            }
        }

        setMessagesAboveCount(userMessagesAbove);
    }, [messages]);

    const scrollToPreviousMessage = useCallback(() => {
        const container = containerRef.current;
        if (!container || messagesAboveCount === 0) return;

        let userCount = 0;
        let targetId = null;

        for (const message of messages) {
            if (message.sender === 'user') {
                userCount += 1;
                if (userCount === messagesAboveCount) {
                    targetId = message.id;
                    break;
                }
            }
        }

        if (!targetId) return;

        const el = messageRefs.current.get(targetId);
        if (!el) return;

        const paddingTop = parseFloat(window.getComputedStyle(container).paddingTop) || 0;
        container.scrollTo({
            top: el.offsetTop - paddingTop,
            behavior: 'smooth',
        });
    }, [messages, messagesAboveCount]);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const onScroll = () => {
            checkAtBottom();
            computeVisibleBounds();
        };

        el.addEventListener('scroll', onScroll, { passive: true });
        return () => el.removeEventListener('scroll', onScroll);
    }, [checkAtBottom, computeVisibleBounds]);

    useEffect(() => {
        checkAtBottom();
    }, [messages, checkAtBottom]);

    useEffect(() => {
        if (messages !== prevMessagesRef.current) {
            if (!isAtBottom) {
                setHasNewContent(true);
            }
            prevMessagesRef.current = messages;
        }
    }, [messages, isAtBottom]);

    useEffect(() => {
        if (isAtBottom) {
            setHasNewContent(false);
        }
    }, [isAtBottom]);

    useLayoutEffect(() => {
        computeVisibleBounds();
    }, [messages, computeVisibleBounds]);

    const scrollToBottom = useCallback(() => {
        const el = containerRef.current;
        if (el) el.scrollTo({ top: getRealContentBottom(), behavior: 'smooth' });
        setHasNewContent(false);
    }, [getRealContentBottom]);

    const [pendingDeleteId, setPendingDeleteId] = useState(null);

    useEffect(() => {
        if (!pendingDeleteId) return;
        const t = setTimeout(() => setPendingDeleteId(null), 3000);
        return () => clearTimeout(t);
    }, [pendingDeleteId]);

    useEffect(() => {
        if (!pendingDeleteId) return;
        const handlePointerDown = (e) => {
            if (!containerRef.current?.contains(e.target)) {
                setPendingDeleteId(null);
            }
        };
        document.addEventListener('pointerdown', handlePointerDown);
        return () => document.removeEventListener('pointerdown', handlePointerDown);
    }, [pendingDeleteId]);

    const [speakingMessageId, setSpeakingMessageId] = useState(null);
    const [speechStatus, setSpeechStatus] = useState('idle');
    const utteranceRef = useRef(null);

    const [finalReasoningDurations, setFinalReasoningDurations] = useState({});
    const [liveReasoningInfo, setLiveReasoningInfo] = useState({ botId: null, startTime: null });

    const speechApiSupported = useMemo(() => typeof window !== 'undefined' && 'speechSynthesis' in window, []);

    const markdownComponents = useMemo(() => ({
        code: CodeBlock,
        a({ href, children }) {
            if (!href) return <span>{children}</span>;
            return (
                <LinkPopover
                    url={href}
                    onScrape={onScrapeUrl}
                    onEmbed={onEmbedUrl}
                    theme={theme}
                >
                    {children}
                </LinkPopover>
            );
        },
    }), [theme, onScrapeUrl, onEmbedUrl]);

    useEffect(() => {
        if (editingMessageId && editInputRef.current) {
            editInputRef.current.focus();
            editInputRef.current.style.height = 'auto';
            editInputRef.current.style.height = `${editInputRef.current.scrollHeight}px`;
        }
    }, [editingMessageId]);

    useEffect(() => {
        const isTimerTicking = isLoading &&
            liveReasoning?.botId &&
            liveReasoning.text.trim().length > 0 &&
            !liveReasoning.contentHasStarted;

        const currentLiveBotId = liveReasoning?.botId;

        if (isTimerTicking) {
            if (currentLiveBotId && currentLiveBotId !== liveReasoningInfo.botId) {
                setLiveReasoningInfo({ botId: currentLiveBotId, startTime: Date.now() });
            }
        } else {
            if (liveReasoningInfo.startTime) {
                const finalDuration = (Date.now() - liveReasoningInfo.startTime) / 1000;
                setFinalReasoningDurations(prev => ({
                    ...prev,
                    [liveReasoningInfo.botId]: finalDuration,
                }));
                setLiveReasoningInfo({ botId: null, startTime: null });
            }
        }
    }, [isLoading, liveReasoning, liveReasoningInfo.botId, liveReasoningInfo.startTime]);

    useEffect(() => {
        return () => {
            if (speechApiSupported) {
                window.speechSynthesis.cancel();
            }
        };
    }, [speechApiSupported]);

    const handleToggleSpeech = useCallback((message) => {
        if (!speechApiSupported) return;

        const isCurrentMessage = message.id === speakingMessageId;

        if (isCurrentMessage) {
            if (speechStatus === 'speaking') {
                window.speechSynthesis.pause();
            } else if (speechStatus === 'paused') {
                window.speechSynthesis.resume();
            }
            return;
        }

        if (window.speechSynthesis.speaking) {
            window.speechSynthesis.cancel();
        }

        const messageNode = messageBodyRefs.current.get(message.id);
        const rawText = messageNode?.innerText || message.text;
        const textToSpeak = cleanTextForSpeech(rawText);

        if (!textToSpeak) {
            console.warn("No speakable content found in the message.");
            return;
        }

        const utterance = new SpeechSynthesisUtterance(textToSpeak);
        utterance.lang = siteLanguage;

        utterance.onstart = () => {
            setSpeakingMessageId(message.id);
            setSpeechStatus('speaking');
        };
        utterance.onend = () => {
            setSpeakingMessageId(null);
            setSpeechStatus('idle');
            utteranceRef.current = null;
        };
        utterance.onpause = () => { if (window.speechSynthesis.paused) setSpeechStatus('paused'); };
        utterance.onresume = () => setSpeechStatus('speaking');
        utterance.onerror = (e) => { console.error("Speech synthesis error:", e); setSpeakingMessageId(null); setSpeechStatus('idle'); };

        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
    }, [speechApiSupported, speakingMessageId, speechStatus, siteLanguage]);

    const handleCopy = async (text, id) => {
        try {
            await navigator.clipboard.writeText(text || '');
            setCopiedId(id);
        } catch (e) {
            // noop
        }
    };

    useEffect(() => {
        if (!copiedId) return;
        const t = setTimeout(() => setCopiedId(null), 1200);
        return () => clearTimeout(t);
    }, [copiedId]);

    // --- Text selection popover: copy & quote helpers ---
    const handleCopySelection = useCallback(async (text) => {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
        } catch {
            // ignore
        }
    }, []);

    const insertQuote = useCallback((text) => {
        if (!text || !inputRef?.current) return;

        const el = inputRef.current;
        el.focus();

        let range = null;

        // Use the saved input caret/selection if available
        const savedRange = inputSelectionRef?.current;
        if (savedRange) {
            try {
                if (el.contains(savedRange.commonAncestorContainer)) {
                    range = savedRange.cloneRange();
                }
            } catch {
                range = null;
            }
        }

        // Fallback: insert at the end of the input
        if (!range) {
            range = document.createRange();
            range.selectNodeContents(el);
            range.collapse(false);
        }

        // Replace any selected text in the input with the quote
        range.deleteContents();

        const safeText = text.replace(/"/g, '\\"');
        const quoted = `"${safeText}" `;

        const textNode = document.createTextNode(quoted);
        range.insertNode(textNode);

        // Move caret after the inserted quote
        range.setStartAfter(textNode);
        range.setEndAfter(textNode);

        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);

        // Update the saved range so the next quote goes after this one
        if (inputSelectionRef) {
            inputSelectionRef.current = range.cloneRange();
        }

        el.dispatchEvent(new Event('input', { bubbles: true }));
    }, [inputRef, inputSelectionRef]);

    // --- Text selection popover: detection ---
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const checkSelection = () => {
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
                setSelectionMenuOpen(false);
                return;
            }

            const text = sel.toString().trim();
            if (!text) {
                setSelectionMenuOpen(false);
                return;
            }

            const range = sel.getRangeAt(0);
            if (!container.contains(range.commonAncestorContainer)) {
                setSelectionMenuOpen(false);
                return;
            }

            const rect = range.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) {
                setSelectionMenuOpen(false);
                return;
            }

            selectedTextRef.current = text;
            setSelectionRect({
                top: rect.bottom,
                left: rect.left,
                width: rect.width,
                height: rect.height,
            });
            setSelectionMenuOpen(true);
        };

        let isPointerDown = false;

        const onPointerDown = (e) => {
            // Ignore clicks inside any popover/dialog
            if (e.target.closest('[role="dialog"]')) return;
            isPointerDown = true;
            setSelectionMenuOpen(false);
        };

        const onPointerUp = (e) => {
            if (e.target.closest('[role="dialog"]')) return;
            isPointerDown = false;
            // Defer so the browser finalizes the selection before we read it
            setTimeout(checkSelection, 0);
        };

        const onSelectionChange = () => {
            // Ignore selection changes emitted mid-drag; we handle those on pointerup.
            // This branch is what lets keyboard selections (Shift+Arrow) still work.
            if (isPointerDown) return;
            checkSelection();
        };

        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('pointerup', onPointerUp);
        document.addEventListener('selectionchange', onSelectionChange);

        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('pointerup', onPointerUp);
            document.removeEventListener('selectionchange', onSelectionChange);
        };
    }, []);

    // Close the selection popover on scroll or resize
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        const closeMenu = () => setSelectionMenuOpen(false);
        container.addEventListener('scroll', closeMenu, { passive: true });
        window.addEventListener('resize', closeMenu);
        return () => {
            container.removeEventListener('scroll', closeMenu);
            window.removeEventListener('resize', closeMenu);
        };
    }, []);

    const isDark = theme === 'dark';
    const activeStartIndex = Math.max(0, messages.length - contextLimit);

    return (
        <div className="relative flex-1 min-h-0 flex flex-col" style={{ backgroundColor: 'var(--aida-body-bg)', color: 'var(--aida-body-text)' }}>
            <div ref={containerRef} className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.map((message, index) => {
                    const messageText = typeof message.text === 'string' ? message.text : '';
                    const trimmedText = messageText.trim();
                    const hasImages = Array.isArray(message.images) && message.images.length > 0;
                    const hasAttachments = Array.isArray(message.attachments) && message.attachments.length > 0;
                    const isBot = message.sender === 'bot';
                    const isEditing = editingMessageId === message.id;

                    const isLastMessage = index === messages.length - 1;
                    const isBotLoading = isBot && isLastMessage && isLoading;

                    const hasBakedInReasoning = message.reasoning && message.reasoning.trim().length > 0;

                    const isLiveReasoningActive = isBotLoading && liveReasoning?.botId === message.id && liveReasoning.text.trim().length > 0;
                    const isTimerDisplayLive = isLiveReasoningActive && !liveReasoning.contentHasStarted;

                    const showReasoning = hasBakedInReasoning || isLiveReasoningActive;
                    const reasoningTextToShow = hasBakedInReasoning ? message.reasoning : (liveReasoning?.text || '');

                    const showThinkingDots = isBotLoading && !showReasoning && trimmedText === '' && !hasImages && !message.error;
                    const hideBotMessage = isBot && !isBotLoading && trimmedText === ''
                        && !hasBakedInReasoning && !message.error && !hasImages;
                    const isMessageActive = index >= activeStartIndex;
                    const opacityClass = isMessageActive ? 'opacity-100' : 'opacity-40 grayscale transition-all duration-500';

                    let canRetry = false;
                    if (isBot && onRetryBotMessage) {
                        for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
                            const candidate = messages[cursor];
                            if (candidate.sender !== 'user') continue;
                            if ((candidate.text || '').trim() === '' && (!candidate.attachments || candidate.attachments.length === 0)) continue;
                            canRetry = true;
                            break;
                        }
                    }

                    if (hideBotMessage) return null;

                    const isPendingDelete = pendingDeleteId === message.id;

                    // Prefer a message-level timestamp if the adapter provided one,
                    // otherwise fall back to the session's creation time.
                    const messageTimestamp = message.createdAt || message.created || sessionCreatedAt;

                    return (
                        <div
                            key={message.id}
                            ref={(el) => {
                                if (el) messageRefs.current.set(message.id, el);
                                else messageRefs.current.delete(message.id);
                            }}
                            className={`flex ${message.sender === 'user' ? 'justify-end pl-10' : 'justify-start'} ${opacityClass}`}
                        >
                            <div className={`flex flex-col w-full ${message.sender === 'user' ? 'items-end' : 'items-start'}`}>
                                {showReasoning && (
                                    <ReasoningDisplay
                                        text={reasoningTextToShow}
                                        theme={theme}
                                        isLive={isTimerDisplayLive}
                                        startTime={isTimerDisplayLive ? liveReasoningInfo.startTime : null}
                                        finalDuration={finalReasoningDurations[message.id] ?? null}
                                    />
                                )}

                                {message.error && (
                                    <div className={`mb-2 p-3 rounded-lg border text-xs ${isDark
                                        ? 'bg-red-900/20 border-red-700/50 text-red-300'
                                        : 'bg-red-50 border-red-200 text-red-600'
                                        }`}>
                                        <div className="flex items-center gap-2 font-medium mb-1">
                                            <HiExclamationTriangle className="w-4 h-4 shrink-0" />
                                            <span>{t('errors.title')}</span>
                                        </div>
                                        <p className="whitespace-pre-wrap break-words leading-relaxed">{message.error}</p>
                                    </div>
                                )}

                                <div
                                    ref={(el) => {
                                        if (el) messageBodyRefs.current.set(message.id, el);
                                        else messageBodyRefs.current.delete(message.id);
                                    }}
                                    className={`${message.sender === 'user' ? 'user-message rounded-l-xl' : 'bot-message'} ${isEditing ? 'w-full' : ''}`}
                                    dir={siteLanguage === 'ar' ? 'rtl' : 'ltr'}
                                >
                                    {hasImages && (
                                        <div className="space-y-2 mb-2">
                                            {message.images.map((img) => (
                                                <button
                                                    key={img.id || img.src}
                                                    type="button"
                                                    onClick={() => onImagePreview && onImagePreview({ ...img, messageId: message.id })}
                                                    className="block"
                                                    aria-label={t('chat.display.openImage')}
                                                >
                                                    <img
                                                        src={img.src}
                                                        alt={img.name || 'uploaded'}
                                                        className="rounded-lg border border-gray-200 max-w-full max-h-64 object-contain transition-transform hover:scale-[1.02]"
                                                    />
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    {isEditing ? (
                                        <div className="w-full">
                                            <textarea
                                                ref={editInputRef}
                                                value={editDraft}
                                                onChange={(e) => {
                                                    setEditDraft(e.target.value);
                                                    e.target.style.height = 'auto';
                                                    e.target.style.height = `${e.target.scrollHeight}px`;
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Escape') {
                                                        e.preventDefault();
                                                        onCancelEdit();
                                                    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                                        e.preventDefault();
                                                        onSaveEdit();
                                                    }
                                                }}
                                                className={`w-full p-2 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 edit-textarea ${isDark ? 'bg-gray-800 text-white border border-gray-700' : 'bg-white text-gray-900 border border-gray-300'
                                                    }`}
                                                rows={1}
                                            />
                                            <div className="flex justify-end gap-2 mt-2">
                                                <button
                                                    onClick={onCancelEdit}
                                                    className={`px-3 py-1 text-xs rounded-md border transition-colors ${isDark ? 'border-gray-600 hover:bg-gray-700 text-gray-300' : 'border-gray-300 hover:bg-gray-100 text-gray-600'
                                                        }`}
                                                >
                                                    {t('common.cancel')}
                                                </button>
                                                <button
                                                    onClick={onSaveEdit}
                                                    className="px-3 py-1 text-xs rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors"
                                                >
                                                    {t('common.save')}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        trimmedText !== '' ? (
                                            isBotLoading ? (
                                                <SmoothMessage
                                                    text={messageText}
                                                    isStreaming={true}
                                                    components={markdownComponents}
                                                />
                                            ) : (
                                                <MemoizedMarkdown
                                                    content={String(messageText)}
                                                    components={markdownComponents}
                                                />
                                            )
                                        ) : (
                                            showThinkingDots ? (
                                                <div className="thinking-dots" role="status" aria-live="polite" aria-label={t('chat.display.thinkingAria')}>
                                                    <span className="dot" />
                                                    <span className="dot" />
                                                    <span className="dot" />
                                                </div>
                                            ) : null
                                        )
                                    )}
                                </div>

                                {message.sender === 'user' && hasAttachments && onViewAttachments && (
                                    <div className="mt-2">
                                        <button
                                            type="button"
                                            onClick={() => onViewAttachments(message)}
                                            className={`flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${isDark
                                                ? 'bg-gray-800/80 border-gray-700/70 text-gray-300 hover:bg-gray-700/80 hover:border-gray-600'
                                                : 'bg-gray-100 border-gray-200 text-gray-700 hover:bg-gray-200 hover:border-gray-300'
                                                }`}
                                            title={t('chat.display.viewAttachments')}
                                        >
                                            <HiPaperClip className="w-4 h-4" />
                                            <span>{t('chat.display.attachmentCount', { count: message.attachments.length })}</span>
                                        </button>
                                    </div>
                                )}

                                {!isBotLoading && !isEditing && (
                                    <div
                                        className="mt-3 flex items-center gap-2 select-none"
                                        style={{ color: message.sender === 'bot' ? 'var(--aida-bot-msg-text)' : 'inherit' }}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => handleCopy(messageText, message.id)}
                                            className="opacity-50 hover:opacity-100 transition-opacity p-1"
                                            aria-label={t('chat.display.copyMessage')}
                                            title={t('chat.display.copyMessage')}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                                                <path d="M16 1H4c-1.1 0-2 .9-2 2v12h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z" />
                                            </svg>
                                        </button>

                                        {speechApiSupported && trimmedText !== '' && (
                                            <button
                                                type="button"
                                                onClick={() => handleToggleSpeech(message)}
                                                className="opacity-50 hover:opacity-100 transition-opacity p-1"
                                                aria-label={
                                                    speakingMessageId === message.id && speechStatus === 'speaking' ? t('chat.display.pauseSpeech')
                                                        : speakingMessageId === message.id && speechStatus === 'paused' ? t('chat.display.resumeSpeech')
                                                            : t('chat.display.readAloud')
                                                }
                                                title={
                                                    speakingMessageId === message.id && speechStatus === 'speaking' ? t('chat.display.pauseSpeech')
                                                        : speakingMessageId === message.id && speechStatus === 'paused' ? t('chat.display.resumeSpeech')
                                                            : t('chat.display.readAloud')
                                                }
                                            >
                                                {speakingMessageId === message.id && speechStatus !== 'idle' ? (
                                                    speechStatus === 'speaking' ? <HiPause className="w-4 h-4" /> : <HiPlay className="w-4 h-4" />
                                                ) : (
                                                    <HiSpeakerWave className="w-4 h-4" />
                                                )}
                                            </button>
                                        )}

                                        {message.sender === 'user' && onRegenerateResponse && (
                                            <button
                                                type="button"
                                                onClick={() => onRegenerateResponse(message.id)}
                                                disabled={isLoading}
                                                className="opacity-50 hover:opacity-100 transition-opacity p-1 disabled:opacity-20 disabled:cursor-not-allowed"
                                                aria-label={t('chat.display.regenerate')}
                                                title={t('chat.display.regenerate')}
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                                                    <path d="M12 6V3L8 7l4 4V8c2.76 0 5 2.24 5 5 0 1.01-.3 1.95-.82 2.73l1.46 1.46C18.54 15.77 19 14.44 19 13c0-3.87-3.13-7-7-7zm-6.64.64L3.9 8.1C3.27 9.36 3 10.66 3 12c0 3.87 3.13 7 7 7v3l4-4-4-4v3c-2.76 0-5-2.24-5-5 0-1.01.3-1.95.82-2.73L5.36 6.64z" />
                                                </svg>
                                            </button>
                                        )}

                                        {message.sender === 'bot' && onRetryBotMessage && canRetry && (
                                            <button
                                                type="button"
                                                onClick={() => onRetryBotMessage(message.id)}
                                                disabled={isLoading}
                                                className="opacity-50 hover:opacity-100 transition-opacity p-1 disabled:opacity-20 disabled:cursor-not-allowed"
                                                aria-label={t('chat.display.retry')}
                                                title={t('chat.display.retry')}
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                                                    <path d="M12 6V3L8 7l4 4V8c2.76 0 5 2.24 5 5 0 1.01-.3 1.95-.82 2.73l1.46 1.46C18.54 15.77 19 14.44 19 13c0-3.87-3.13-7-7-7zm-6.64.64L3.9 8.1C3.27 9.36 3 10.66 3 12c0 3.87 3.13 7 7 7v3l4-4-4-4v3c-2.76 0-5-2.24-5-5 0-1.01.3-1.95.82-2.73L5.36 6.64z" />
                                                </svg>
                                            </button>
                                        )}

                                        {onStartEdit && (
                                            <button
                                                type="button"
                                                onClick={() => onStartEdit(message)}
                                                className="opacity-50 hover:opacity-100 transition-opacity p-1"
                                                aria-label={t('chat.display.edit')}
                                                title={t('chat.display.edit')}
                                            >
                                                <HiPencilSquare className="w-4 h-4" />
                                            </button>
                                        )}

                                        {onDeleteMessage && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (isPendingDelete) {
                                                        onDeleteMessage(message.id);
                                                        setPendingDeleteId(null);
                                                    } else {
                                                        setPendingDeleteId(message.id);
                                                    }
                                                }}
                                                disabled={isLoading}
                                                className={`transition-all p-1 rounded disabled:opacity-20 disabled:cursor-not-allowed ${isPendingDelete
                                                    ? 'text-red-500 bg-red-500/15 ring-1 ring-red-500/40 scale-110 opacity-100'
                                                    : 'opacity-50 hover:opacity-100 hover:text-red-500'
                                                    }`}
                                                aria-label={isPendingDelete ? t('chat.display.deleteConfirm') : t('chat.display.delete')}
                                                title={isPendingDelete ? t('chat.display.deleteConfirm') : t('chat.display.delete')}
                                            >
                                                <HiTrash className="w-4 h-4" />
                                            </button>
                                        )}

                                        {message.sender === 'bot' && (message.meta || messageTimestamp) && (
                                            <MessageInfoPopover
                                                meta={message.meta}
                                                theme={theme}
                                                createdAt={messageTimestamp}
                                            />
                                        )}

                                        {copiedId === message.id && (
                                            <span className="text-xs text-green-600">{t('common.copied')}</span>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}
                {pinnedMessageId && <div ref={spacerRef} aria-hidden="true" style={{ height: 0 }} />}
            </div>

            {messagesAboveCount > 0 && (
                <button
                    type="button"
                    onClick={scrollToPreviousMessage}
                    aria-label={t('chat.display.scrollUpAria', { count: messagesAboveCount })}
                    title={t('chat.display.scrollUpTitle', { count: messagesAboveCount })}
                    className={`absolute right-4 bottom-[4.5rem] z-10 rounded-full px-2 py-3 shadow-lg border transition-all hover:scale-105 ${isDark
                        ? 'bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                        : 'bg-white border-gray-200 text-gray-500 hover:text-gray-800'
                        }`}
                >
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-xs font-semibold min-w-[1rem] text-center leading-none">
                            {messagesAboveCount}
                        </span>
                        <HiArrowUp className="w-4 h-4" />
                    </div>
                </button>
            )}

            {!isAtBottom && (
                <button
                    type="button"
                    onClick={scrollToBottom}
                    aria-label={t('chat.display.scrollToLatest')}
                    title={hasNewContent ? t('chat.display.newMessageTitle') : t('chat.display.scrollToLatest')}
                    className={`absolute bottom-4 right-4 z-10 rounded-full p-2 shadow-lg border transition-all hover:scale-105 ${hasNewContent
                        ? (isDark
                            ? 'bg-gray-800 border-green-400 text-green-400 hover:bg-gray-700 hover:text-green-300'
                            : 'bg-white border-green-500 text-green-600 hover:bg-green-50 hover:text-green-700')
                        : (isDark
                            ? 'bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                            : 'bg-white border-gray-200 text-gray-500 hover:text-gray-800')
                        }`}
                >
                    <HiArrowDown className="w-4 h-4" />
                </button>
            )}

            {/* Invisible anchor used to position the text-selection popover */}
            {selectionMenuOpen && selectionRect && (
                <span
                    ref={selectionAnchorRef}
                    aria-hidden="true"
                    style={{
                        position: 'fixed',
                        top: selectionRect.top,
                        left: selectionRect.left,
                        width: 1,
                        height: 1,
                        pointerEvents: 'none',
                        opacity: 0,
                    }}
                />
            )}

            <LinkPopover
                open={selectionMenuOpen}
                onOpenChange={(open) => {
                    setSelectionMenuOpen(open);
                    // Only clear the chat selection if the input is not focused.
                    // This prevents the cursor from being removed after inserting a quote.
                    if (!open && document.activeElement !== inputRef.current) {
                        window.getSelection()?.removeAllRanges();
                    }
                }}
                anchorRef={selectionAnchorRef}
                theme={theme}
                title={t('chat.display.selectedText')}
                actions={[
                    {
                        id: 'quote',
                        label: t('chat.display.quoteText'),
                        icon: HiChatBubbleLeftRight,
                        onClick: () => insertQuote(selectedTextRef.current),
                    },
                    {
                        id: 'copy',
                        label: t('common.copy'),
                        icon: HiClipboard,
                        onClick: () => handleCopySelection(selectedTextRef.current),
                    },
                ]}
            />
        </div>
    );
};

export default ChatDisplay;