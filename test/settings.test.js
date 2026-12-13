const test = require('node:test');
const assert = require('node:assert/strict');
const Settings = require('../public/settings');

test('old workspaces get defaults and invalid settings are rejected', () => {
  assert.deepEqual(Settings.normalize(undefined), Settings.defaults);
  assert.throws(() => Settings.normalize({ ...Settings.defaults, language: 'invalid' }), /Invalid settings/);
});

test('date formats round-trip and reject ambiguous or invalid inputs', () => {
  for (const [format, display] of [['iso', '2024-02-29'], ['mdy', '02/29/2024'], ['dmy', '29/02/2024']]) {
    assert.equal(Settings.formatDate('2024-02-29', format), display);
    assert.equal(Settings.parseDate(display, format), '2024-02-29');
  }
  assert.equal(Settings.parseDate('', 'iso'), '');
  assert.throws(() => Settings.parseDate('02/03/2024', 'iso'), /Invalid date/);
  assert.throws(() => Settings.parseDate('02/29/2026', 'mdy'), /Invalid date/);
});

test('number format choices produce their documented grouping', () => {
  assert.equal(Settings.formatNumber(1234567.89, 'en-US'), '1,234,567.89');
  assert.equal(Settings.formatNumber(1234567.89, 'de-DE'), '1.234.567,89');
  assert.equal(Settings.formatNumber(1234567.89, 'hi-IN'), '12,34,567.89');
});
