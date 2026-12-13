'use strict';

const I18n = (() => {
  const headings = [...document.querySelectorAll('h1')].map((node) => ({
    node, source: node.textContent.trim(), original: node.innerHTML
  }));
  const textNodes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest('h1, script, style, textarea, #setting-language, #setting-date, #setting-number')) continue;
    const source = node.textContent.trim();
    if (!source || /^[0-9 /]+$/.test(source) || source === 'Job Spec Lens' || source === 'J') continue;
    const original = node.textContent;
    textNodes.push({ node, source, before: original.match(/^\s*/)[0], after: original.match(/\s*$/)[0] });
  }
  const attributes = [];
  for (const node of document.querySelectorAll('[placeholder], [aria-label]')) {
    for (const name of ['placeholder', 'aria-label']) {
      const source = node.getAttribute(name);
      if (source && source !== 'llama3.2' && source !== 'https://...') attributes.push({ node, name, source });
    }
  }

  function t(source, locale, values = {}) {
    const translated = locale === 'en' ? source : TRANSLATIONS[locale]?.[source] || source;
    return translated.replace(/\{([a-z]+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match);
  }

  function apply(locale) {
    document.documentElement.lang = locale;
    for (const { node, source, original } of headings) {
      if (locale === 'en') node.innerHTML = original;
      else node.textContent = t(source, locale);
    }
    for (const { node, source, before, after } of textNodes) node.textContent = before + t(source, locale) + after;
    for (const { node, name, source } of attributes) node.setAttribute(name, t(source, locale));
  }

  return { t, apply };
})();
