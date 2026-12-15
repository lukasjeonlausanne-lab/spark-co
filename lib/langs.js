// The languages Spark speaks. Codes match public/i18n.js and public/lang/*.json.
import STRINGS from './strings.js';

export const LANG_NAMES = {
  en: 'English', ko: 'Korean', ja: 'Japanese', 'zh-CN': 'Simplified Chinese', 'zh-TW': 'Traditional Chinese',
  es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian', nl: 'Dutch', ru: 'Russian',
  ar: 'Arabic', hi: 'Hindi', bn: 'Bengali', id: 'Indonesian', ms: 'Malay', vi: 'Vietnamese', th: 'Thai',
  tr: 'Turkish', pl: 'Polish', uk: 'Ukrainian', sv: 'Swedish', nb: 'Norwegian (Bokmål)', da: 'Danish',
  fi: 'Finnish', el: 'Greek', cs: 'Czech', hu: 'Hungarian', ro: 'Romanian', he: 'Hebrew', fa: 'Persian',
};

export const LANG_CODES = Object.keys(LANG_NAMES);

// Any value a browser might send ("zh-cn", "pt-BR", "no") becomes one of our codes, or English.
export function pickLang(v) {
  const s = String(v || '').trim();
  if (LANG_NAMES[s]) return s;
  const low = s.toLowerCase().replace('_', '-');
  if (low.startsWith('zh')) return /tw|hk|mo|hant/.test(low) ? 'zh-TW' : 'zh-CN';
  const base = low.split('-')[0];
  if (base === 'no' || base === 'nn') return 'nb';
  return LANG_NAMES[base] ? base : 'en';
}

export const langName = (code) => LANG_NAMES[pickLang(code)];

// Server phrases for a language, or null for English (which has its own wording in local.js).
export const phrases = (code) => (pickLang(code) === 'en' ? null : STRINGS[pickLang(code)] || null);
