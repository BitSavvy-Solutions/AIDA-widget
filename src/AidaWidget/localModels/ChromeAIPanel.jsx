/* src/AidaWidget/localModels/ChromeAIPanel.jsx */
import React, { useEffect } from 'react';
import { Trans } from 'react-i18next';
import {
    HiArrowPath, HiExclamationTriangle, HiOutlineSparkles,
    HiOutlineArrowDownTray,
} from 'react-icons/hi2';
import CopyableCode from '../CopyableCode';
import { useAppTranslation } from '../i18n/hooks/useAppTranslation';

// Badge colors/pulse live here; labels resolve through aida.json
// (chromeAI.phase.*) at render time.
const BADGE_META = {
    checking: { cls: 'bg-gray-700/60 text-gray-400', pulse: true },
    available: { cls: 'bg-emerald-500/15 text-emerald-300' },
    downloadable: { cls: 'bg-amber-500/15 text-amber-300' },
    downloading: { cls: 'bg-blue-500/15 text-blue-300' },
    unavailable: { cls: 'bg-gray-700/60 text-gray-500' },
    unsupported: { cls: 'bg-gray-700/60 text-gray-500' },
    'flag-disabled': { cls: 'bg-amber-500/15 text-amber-300' },
    error: { cls: 'bg-red-500/15 text-red-300' },
};

const badgeFor = (phase, isDark) => BADGE_META[phase] || BADGE_META.checking;

/**
 * Click-to-copy code chip (used for chrome://flags).
 * Copies its text on click, then confirms with a check icon
 * and a small "Copied!" tooltip for ~1.6s.
 */


const ChromeAIPanel = ({ chromeAI, theme = 'dark', onClose }) => {
    const { t } = useAppTranslation('AIDA');
    const {
        defs, statuses, support,
        checkAll, enableApi,
    } = chromeAI;

    const isDark = theme === 'dark';

    // Mounting this panel means its tab just became visible: re-sweep so the
    // panel always reflects the latest download state.
    useEffect(() => {
        checkAll();
    }, [checkAll]);

    const readyCount = defs.filter(d => statuses[d.key]?.phase === 'available').length;
    const anyChecking = defs.some(d => statuses[d.key]?.phase === 'checking');

    const subText = isDark ? 'text-gray-500' : 'text-gray-400';
    const tealBtn = 'flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
    const ghostBtn = `flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${isDark ? 'border-gray-700 hover:bg-gray-800 text-gray-300' : 'border-gray-300 hover:bg-gray-100 text-gray-600'
        }`;

    const badgeLabelFor = (phase) => (
        BADGE_META[phase] ? t(`chromeAI.phase.${phase}`) : t('chromeAI.phase.checking')
    );

    const renderCard = (def) => {
        const state = statuses[def.key] || { phase: 'checking' };
        const { phase, progress, error } = state;
        const badge = badgeFor(phase, isDark);
        const badgeLabel = badgeLabelFor(phase);
        const isDead = phase === 'unavailable' || phase === 'unsupported';
        const isBusy = phase === 'checking' || phase === 'downloading';

        return (
            <div
                key={def.key}
                className={`rounded-lg border p-3 transition-opacity ${isDark ? 'bg-gray-950 border-gray-700' : 'bg-gray-50 border-gray-200'
                    } ${isDead ? 'opacity-60' : ''}`}
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <HiOutlineSparkles className={`w-4 h-4 shrink-0 ${isDead ? 'opacity-50' : 'text-teal-400'}`} />
                        <span className={`text-xs font-semibold truncate ${isDark ? 'text-gray-100' : 'text-gray-800'}`}>
                            {def.label}
                        </span>
                    </div>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${badge.cls} ${badge.pulse ? 'animate-pulse' : ''}`}>
                        {phase === 'downloading' && typeof progress === 'number'
                            ? t('chromeAI.downloadingPercent', { percent: progress })
                            : badgeLabel}
                    </span>
                </div>

                <p className={`mt-1 text-[11px] ${subText}`}>{def.tagline}</p>

                {state.modalities && (() => {
                    const audioBadge = badgeFor(state.modalities.audio || 'unavailable', isDark);
                    const audioLabel = badgeLabelFor(state.modalities.audio || 'unavailable');
                    const chatBadge = badgeFor(phase, isDark);
                    return (
                        <div className={`mt-2 space-y-1 rounded-lg border px-2.5 py-2 ${isDark ? 'border-gray-800 bg-gray-900/40' : 'border-gray-200 bg-gray-50'
                            }`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className={`text-[11px] ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                                    Browser Local AI
                                    <span className="opacity-60"> ({state.modalities.image === 'available' ? t('chromeAI.textImage') : t('chromeAI.textOnly')})</span>
                                </span>
                                <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${chatBadge.cls}`}>
                                    {badgeLabelFor(phase)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className={`text-[11px] ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                                    Browser Local AI
                                    <span className="opacity-60"> ({t('chromeAI.transcription')})</span>
                                </span>
                                <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${audioBadge.cls}`}>
                                    {audioLabel}
                                </span>
                            </div>
                        </div>
                    );
                })()}

                {/* Hint while the availability probe is running */}
                {phase === 'checking' && (
                    <p className={`mt-2 text-[11px] leading-relaxed ${subText}`}>
                        <Trans
                            t={t}
                            i18nKey="chromeAI.checkingHint"
                            components={[<CopyableCode text="chrome://flags" isDark={isDark} key="flags" />]}
                        />
                    </p>
                )}

                {/* Probe timed out: the flag is almost certainly off in this Chromium fork */}
                {phase === 'flag-disabled' && (
                    <div className={`mt-2 rounded-lg border p-2.5 text-[11px] leading-relaxed flex items-start gap-2 ${isDark ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-700'
                        }`}>
                        <HiExclamationTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <p>
                            <Trans
                                t={t}
                                i18nKey="chromeAI.flagDisabled"
                                components={[
                                    <CopyableCode text="chrome://flags" isDark={isDark} key="flags" />,
                                    <span className="font-semibold" key="api" />,
                                ]}
                            />
                        </p>
                    </div>
                )}

                {phase === 'downloading' && (
                    <div className={`mt-2 h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-gray-800' : 'bg-gray-200'}`}>
                        {typeof progress === 'number' ? (
                            <div className="h-full rounded-full bg-teal-500 transition-all duration-300" style={{ width: `${progress}%` }} />
                        ) : (
                            <div className="h-full w-full rounded-full bg-teal-500/40 animate-pulse" />
                        )}
                    </div>
                )}

                {phase === 'error' && error && (
                    <p className={`mt-2 text-[11px] break-words ${isDark ? 'text-red-300' : 'text-red-600'}`}>{error}</p>
                )}

                <div className="mt-2.5 flex justify-end gap-2">
                    {phase === 'downloadable' && (
                        <button type="button" onClick={() => enableApi(def.key)} className={tealBtn}>
                            <HiOutlineArrowDownTray className="w-3.5 h-3.5" />
                            {t('chromeAI.enable')}
                        </button>
                    )}
                    {phase === 'error' && (
                        <button type="button" onClick={() => enableApi(def.key)} className={tealBtn}>
                            <HiArrowPath className="w-3.5 h-3.5" />
                            {t('common.retry')}
                        </button>
                    )}
                    {phase === 'flag-disabled' && (
                        <button type="button" onClick={checkAll} className={ghostBtn}>
                            <HiArrowPath className="w-3.5 h-3.5" />
                            {t('chromeAI.recheck')}
                        </button>
                    )}
                    {(isDead || phase === 'checking' || phase === 'downloading') && (
                        <button type="button" disabled className={ghostBtn}>
                            {phase === 'checking' ? t('chromeAI.ellipsis') : phase === 'downloading' ? t('chromeAI.phase.downloading') : badgeLabel}
                        </button>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="flex flex-col">
            {/* Body */}
            <div className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto custom-scrollbar">
                {/* Summary row */}
                <div className="flex items-center justify-between gap-2">
                    <p className={`text-[11px] leading-snug ${subText}`}>
                        {t('chromeAI.summary')}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-[10px] font-semibold ${readyCount > 0 ? (isDark ? 'text-emerald-300' : 'text-emerald-600') : subText}`}>
                            {t('chromeAI.readyCount', { ready: readyCount, total: defs.length })}
                        </span>
                        <button
                            type="button"
                            onClick={checkAll}
                            disabled={anyChecking}
                            className={`p-1.5 rounded-lg transition-colors disabled:opacity-50 ${isDark ? 'hover:bg-gray-800 text-gray-400' : 'hover:bg-gray-100 text-gray-500'
                                }`}
                            title={t('chromeAI.recheckAria')}
                            aria-label={t('chromeAI.recheckAria')}
                        >
                            <HiArrowPath className={`w-3.5 h-3.5 ${anyChecking ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Unsupported banner: feature stays visible but greyed out */}
                {!support.supported && (
                    <div className={`rounded-lg border p-3 text-xs leading-relaxed ${isDark ? 'bg-amber-500/5 border-amber-500/30 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-700'
                        }`}>
                        <div className="flex items-start gap-2">
                            <HiExclamationTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <p>
                                <Trans
                                    t={t}
                                    i18nKey="chromeAI.unsupportedBanner"
                                    components={[<CopyableCode text="chrome://flags" isDark={isDark} key="flags" />]}
                                />
                            </p>
                        </div>
                    </div>
                )}

                {defs.map(renderCard)}
            </div>

            {/* Footer */}
            <div className={`flex items-center justify-end px-5 py-3.5 border-t ${isDark ? 'border-gray-800' : 'border-gray-100'}`}>
                <button
                    type="button"
                    onClick={onClose}
                    className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-500 text-white transition-colors min-w-[92px]"
                >
                    {t('common.done')}
                </button>
            </div>
        </div>
    );
};

export default ChromeAIPanel;