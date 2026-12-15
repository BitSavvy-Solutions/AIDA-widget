/* src/AidaWidget/i18n/index.js */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import enCommon from './locales/en/common.json';
import enAida from './locales/en/aida.json';
import arCommon from './locales/ar/common.json';
import arAida from './locales/ar/aida.json';

export const FALLBACK_LANGUAGE = 'en';

const resources = {
  en: {
    common: enCommon,
    aida: enAida,
  },
  ar: {
    common: arCommon,
    aida: arAida,
  },
};

i18n.use(initReactI18next).init({
  resources,
  lng: FALLBACK_LANGUAGE,
  fallbackLng: FALLBACK_LANGUAGE,
  fallbackNS: ['common'],
  ns: ['common', 'aida'],
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
  parseMissingKeyHandler: (lng, ns, key) => {
    console.warn(`[i18n] Missing translation: ${ns}:${key}`);
    return key;
  },
});

export default i18n;