'use strict';

const Settings = ((insights) => {
  const defaults = Object.freeze({ language: 'en', aiLanguage: 'original', theme: 'light', dateFormat: 'iso', numberFormat: 'en-US' });
  const choices = {
    language: ['en', 'es-MX', 'fil-PH', 'ko-KR', 'hi-IN', 'zh-CN', 'ja-JP'],
    aiLanguage: ['original', 'interface'],
    theme: ['light', 'dark'],
    dateFormat: ['iso', 'mdy', 'dmy'],
    numberFormat: ['en-US', 'de-DE', 'hi-IN']
  };
  const datePatterns = { iso: 'YYYY-MM-DD', mdy: 'MM/DD/YYYY', dmy: 'DD/MM/YYYY' };

  function normalize(value) {
    if (value === undefined) return { ...defaults };
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(choices).some((key) => !choices[key].includes(value[key]))) {
      throw new Error('Invalid settings.');
    }
    return Object.fromEntries(Object.keys(choices).map((key) => [key, value[key]]));
  }

  function formatDate(value, format) {
    if (!value) return '';
    if (!insights.isCalendarDate(value) || !datePatterns[format]) throw new Error('Invalid date or date format.');
    const [year, month, day] = value.split('-');
    return format === 'mdy' ? `${month}/${day}/${year}` : format === 'dmy' ? `${day}/${month}/${year}` : value;
  }

  function parseDate(value, format) {
    const input = value.trim();
    if (!input) return '';
    if (!datePatterns[format]) throw new Error('Invalid date format.');
    const match = input.match(format === 'iso' ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) throw new Error('Invalid date.');
    const date = format === 'iso' ? input : format === 'mdy'
      ? `${match[3]}-${match[1]}-${match[2]}` : `${match[3]}-${match[2]}-${match[1]}`;
    if (!insights.isCalendarDate(date)) throw new Error('Invalid date.');
    return date;
  }

  function formatNumber(value, format) {
    if (!choices.numberFormat.includes(format) || !Number.isFinite(value)) throw new Error('Invalid number format.');
    return new Intl.NumberFormat(format).format(value);
  }

  return { defaults, choices, datePatterns, normalize, formatDate, parseDate, formatNumber };
})(typeof module !== 'undefined' ? require('./insights') : Insights);

if (typeof module !== 'undefined') module.exports = Settings;
