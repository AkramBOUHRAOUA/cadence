// Interface language. English strings are the keys; the French table below
// translates them. A string missing from the table is shown in English.

import { FR } from './i18n-fr.js';

let lang = 'en';

export function setLang(l) {
  lang = l === 'fr' ? 'fr' : 'en';
  document.documentElement.lang = lang;
}

export function getLang() {
  return lang;
}

export function locale() {
  return lang === 'fr' ? 'fr-FR' : 'en-GB';
}

/** t('{n} days left', { n: 3 }) */
export function t(s, vars) {
  let out = (lang === 'fr' && FR[s]) || s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return out;
}

/** Pick the singular or plural form: tn(n, '{n} day', '{n} days'). */
export function tn(n, one, many, vars = {}) {
  return t(n === 1 ? one : many, { n, ...vars });
}
