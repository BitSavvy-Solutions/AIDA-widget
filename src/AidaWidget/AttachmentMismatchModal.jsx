/* src/AidaWidget/AttachmentMismatchModal.jsx */
import React, { useMemo, useEffect } from 'react';
import { Trans } from 'react-i18next';
import {
    HiExclamationTriangle, HiXMark, HiPhoto, HiDocument,
    HiOutlineMicrophone, HiOutlineRectangleStack, HiOutlineDocument,
} from 'react-icons/hi2';
import { useAppTranslation } from './i18n/hooks/useAppTranslation';

const TYPE_ICONS = {
    image: HiPhoto,
    pdf: HiDocument,
    audio: HiOutlineMicrophone,
    video: HiOutlineRectangleStack,
};

// Singular/plural labels come from aida.json (attachmentTypes.<type>.one/.other)
// so they translate; unknown types fall back to the raw type string.
const metaFor = (type, t) => ({
    Icon: TYPE_ICONS[type] || HiOutlineDocument,
    one: t(`attachmentTypes.${type}.one`, { defaultValue: type }),
    other: t(`attachmentTypes.${type}.other`, { defaultValue: type }),
});

const joinPhrase = (parts) => (
    parts.length <= 1
        ? (parts[0] || '')
        : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
);

const AttachmentMismatchModal = ({
    isOpen,
    onClose,
    unsupportedAttachments = [],
    modelLabel = 'This model',
    canSendWithout = true,
    onSendWithout,
    onChangeModel,
    theme = 'dark',
}) => {
    const { t } = useAppTranslation('AIDA');

    const groups = useMemo(() => {
        const map = new Map();
        for (const item of unsupportedAttachments) {
            const type = item?.type || 'file';
            let group = map.get(type);
            if (!group) {
                group = { type, current: 0, history: 0 };
                map.set(type, group);
            }
            if (item.source === 'history') group.history += 1;
            else group.current += 1;
        }
        return [...map.values()];
    }, [unsupportedAttachments]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    if (!isOpen || groups.length === 0) return null;

    const isDark = theme === 'dark';
    const hasHistoryItems = unsupportedAttachments.some((i) => i.source === 'history');

    const phrase = joinPhrase(groups.map((g) => {
        const meta = metaFor(g.type, t);
        const count = g.current + g.history;
        return `${count} ${count === 1 ? meta.one : meta.other}`;
    }));

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4" role="dialog" aria-modal="true" aria-label={t('mismatch.title')}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

            <div className={`relative z-10 w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden border ${
                isDark ? 'bg-gray-900 border-gray-700/80 text-gray-100' : 'bg-white border-gray-200 text-gray-900'
            }`}>
                {/* Header */}
                <div className={`flex items-center justify-between px-5 py-4 border-b ${isDark ? 'border-gray-800' : 'border-gray-100'}`}>
                    <div className="flex items-center gap-2">
                        <div className={`p-1.5 rounded-lg ${isDark ? 'bg-amber-500/15 text-amber-400' : 'bg-amber-50 text-amber-600'}`}>
                            <HiExclamationTriangle className="w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-semibold">{t('mismatch.title')}</h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className={`p-1 rounded-lg transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400' : 'hover:bg-gray-100 text-gray-500'}`}
                        aria-label={t('close')}
                    >
                        <HiXMark className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="px-5 py-4 space-y-3">
                    <p className={`text-sm leading-relaxed ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                        <Trans
                            t={t}
                            i18nKey="mismatch.cannotProcess"
                            values={{ model: modelLabel, phrase }}
                            components={[<span className="font-semibold" key="model" />]}
                        />
                    </p>

                    <div className={`rounded-lg border divide-y ${
                        isDark ? 'border-gray-700 divide-gray-800 bg-gray-950/50' : 'border-gray-200 divide-gray-100 bg-gray-50'
                    }`}>
                        {groups.map((group) => {
                            const { Icon, one, other } = metaFor(group.type, t);
                            const total = group.current + group.history;
                            const sources = [];
                            if (group.current > 0) sources.push(t('mismatch.inThisMessage', { n: group.current }));
                            if (group.history > 0) sources.push(t('mismatch.fromEarlier', { n: group.history }));
                            return (
                                <div key={group.type} className="flex items-center gap-2.5 px-3 py-2">
                                    <Icon className={`w-4 h-4 shrink-0 ${isDark ? 'text-gray-400' : 'text-gray-500'}`} />
                                    <span className={`text-xs font-medium ${isDark ? 'text-gray-200' : 'text-gray-700'}`}>
                                        {total} {total === 1 ? one : other}
                                    </span>
                                    <span className={`ml-auto text-[10px] ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                                        {sources.join(' · ')}
                                    </span>
                                </div>
                            );
                        })}
                    </div>

                    {hasHistoryItems && (
                        <p className={`text-xs leading-relaxed ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                            {t('mismatch.historyNote')}
                        </p>
                    )}

                    <p className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                        {t('mismatch.question')}
                    </p>
                </div>

                {/* Footer */}
                <div className={`flex items-center justify-end gap-2 px-5 py-3.5 border-t ${isDark ? 'border-gray-800' : 'border-gray-100'}`}>
                    <button
                        type="button"
                        onClick={onSendWithout}
                        disabled={!canSendWithout}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            isDark ? 'border-gray-700 hover:bg-gray-800 text-gray-200' : 'border-gray-200 hover:bg-gray-50 text-gray-700'
                        }`}
                        title={canSendWithout ? t('mismatch.sendWithoutTitle') : t('mismatch.sendWithoutBlockedTitle')}
                    >
                        {t('mismatch.sendWithout')}
                    </button>
                    {onChangeModel && (
                        <button
                            type="button"
                            onClick={onChangeModel}
                            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-brand-coral hover:bg-brand-coral/90 text-white transition-colors shadow-sm"
                        >
                            {t('mismatch.changeModel')}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AttachmentMismatchModal;