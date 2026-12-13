const test = require('node:test');
const assert = require('node:assert/strict');
const translations = require('../public/translations');
const Settings = require('../public/settings');

test('all supported translations have matching keys and interpolation placeholders', () => {
  const locales = Settings.choices.language.filter((language) => language !== 'en');
  assert.deepEqual(Object.keys(translations).sort(), locales.sort());
  const keys = Object.keys(translations['es-MX']).sort();
  for (const key of ['Settings', 'draft', '{name}: {count} job', '{name}: {count} jobs', 'UI translations are AI-generated and provided for convenience.']) assert.ok(keys.includes(key));
  for (const locale of locales) {
    assert.deepEqual(Object.keys(translations[locale]).sort(), keys, locale);
    for (const key of keys) {
      assert.equal(typeof translations[locale][key], 'string', `${locale}: ${key}`);
      assert.ok(translations[locale][key].trim(), `${locale}: ${key}`);
      assert.deepEqual(
        (translations[locale][key].match(/\{[a-z]+\}/g) || []).sort(),
        (key.match(/\{[a-z]+\}/g) || []).sort(),
        `${locale}: ${key}`
      );
    }
  }
});
