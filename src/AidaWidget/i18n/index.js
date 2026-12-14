/* src/AidaWidget/i18n/index.js */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import enCommon from './locales/en/common.json';
import enAida from './locales/en/aida.json';

export const FALLBACK_LANGUAGE = 'en';

// Bundled resources are the guaranteed floor: the app renders correctly even
// when a future backend translation service is unreachable. Phase 4 will add
// an HTTP backend that merges fresher values (and new languages) on top.
const resources = {
  en: {
    common: enCommon,
    aida: enAida,
  },
};

i18n.use(initReactI18next).init({
  resources,
  lng: FALLBACK_LANGUAGE,
  fallbackLng: FALLBACK_LANGUAGE,

  // Keys missing in an app's own namespace resolve through these, in order.
  // Per-app chains live in config.js; this global floor covers 'common'.
  fallbackNS: ['common'],

  ns: ['common', 'aida'],
  defaultNS: 'common',

  interpolation: { escapeValue: false }, // React already escapes output
  react: { useSuspense: false },

  // Phase 4: replace the console.warn with a POST to the Universal Language
  // Service so new keys surface on the translation dashboard automatically.
  // Same code shape, different destination — that is the design goal.
  parseMissingKeyHandler: (lng, ns, key) => {
    console.warn(`[i18n] Missing translation: ${ns}:${key}`);
    return key;
  },
});

export default i18n;