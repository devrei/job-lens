const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const temporaryData = fs.mkdtempSync(path.join(os.tmpdir(), 'job-spec-lens-test-'));
const backupPath = path.join(temporaryData, 'workspace-backup.json');
app.setPath('userData', temporaryData);
app.on('browser-window-created', (_event, window) => window.hide());
dialog.showSaveDialog = async () => ({ canceled: false, filePath: backupPath });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [backupPath] });
let lastSuggestedInput;
let lastDraftInput;
let lastComparisonInput;
require('../model').suggestTargets = async (input) => {
  lastSuggestedInput = input;
  await new Promise((resolve) => setTimeout(resolve, 75));
  return [
    { title: 'Learning Facilitator', reason: 'Adult instruction.', profile_quote: 'adult learners' },
    { title: 'Workshop Facilitator', reason: 'Adult instruction.', profile_quote: 'adult learners' }
  ];
};
require('../model').generateDraft = async (input) => {
  lastDraftInput = input;
  await new Promise((resolve) => setTimeout(resolve, 75));
  return '# Generated synthetic resume';
};
require('../model').compareTargets = async (input) => {
  lastComparisonInput = input;
  await new Promise((resolve) => setTimeout(resolve, 75));
  return {
    recommended_target: input.targets[0],
    recommendation_reason: 'Synthetic comparison.',
    assessments: input.targets.map((target) => ({
      target, match: 'mixed', confidence: 'medium', summary: 'Synthetic evidence.',
      evidence: [], gaps: []
    }))
  };
};
require('../model').analyzeJob = async () => ({
  company: { value: 'Demo Workshop', quote: 'Demo Workshop' },
  company_about: { value: 'Makes furniture', quote: 'Makes furniture' },
  posted_date: { value: 'June 1', quote: 'Posted June 1' },
  deadline: { value: 'July 1', quote: 'Deadline July 1' },
  applicant_count: { value: '25 applicants', quote: '25 applicants' },
  required_experience: [],
  preferred_experience: [],
  required_skills: [{ value: 'Woodworking', quote: 'Requires woodworking' }],
  preferred_skills: []
});
require('../main');

app.whenReady().then(async () => {
  const window = BrowserWindow.getAllWindows()[0];
  if (window.webContents.isLoading()) {
    await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
  }
  await window.webContents.executeJavaScript(`
    document.getElementById('profile').value = 'Synthetic engineer at Example Co.';
    document.getElementById('profile').dispatchEvent(new Event('input'));
    document.getElementById('target-input').value = 'Software Engineer';
    document.getElementById('target-form').requestSubmit();
    document.getElementById('blank-draft').click();
    document.getElementById('draft-content').value = '# Synthetic resume';
    document.getElementById('draft-content').dispatchEvent(new Event('input'));
  `);
  window.webContents.reload();
  await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
  const result = await window.webContents.executeJavaScript(`({
    profile: document.getElementById('profile').value,
    target: document.getElementById('draft-target').value,
    draft: document.getElementById('draft-content').value
  })`);
  assert.deepEqual(result, {
    profile: 'Synthetic engineer at Example Co.',
    target: 'Software Engineer',
    draft: '# Synthetic resume'
  });
  await window.webContents.executeJavaScript("document.querySelector('[data-page=\"resumes\"]').focus()");
  await window.webContents.executeJavaScript('document.activeElement.click()');
  const keyboardNavigation = await window.webContents.executeJavaScript(`({
    active: document.activeElement.tagName,
    heading: document.activeElement.textContent,
    selected: document.querySelector('[data-page="resumes"]').getAttribute('aria-current'),
    previousHidden: document.getElementById('profile-page').hidden
  })`);
  assert.equal(keyboardNavigation.active, 'H1', JSON.stringify(keyboardNavigation));
  assert.match(keyboardNavigation.heading, /One story/);
  assert.equal(keyboardNavigation.selected, 'page');
  assert.equal(keyboardNavigation.previousHidden, true);
  const removalFocus = await window.webContents.executeJavaScript(`(() => {
    document.querySelector('[data-page="profile"]').click();
    const input = document.getElementById('target-input');
    input.value = 'Temporary target';
    document.getElementById('target-form').requestSubmit();
    const remove = document.querySelector('#target-list li:last-child button');
    remove.focus();
    remove.click();
    return { label: document.activeElement.getAttribute('aria-label'), count: document.querySelectorAll('#target-list li').length };
  })()`);
  assert.deepEqual(removalFocus, { label: 'Remove Software Engineer', count: 1 });
  window.webContents.setZoomFactor(2);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const zoomLayout = await window.webContents.executeJavaScript(`({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    navigation: [...document.querySelectorAll('.nav')].every(button => button.getBoundingClientRect().width > 0)
  })`);
  assert.equal(zoomLayout.scrollWidth, zoomLayout.width);
  assert.equal(zoomLayout.navigation, true);
  window.webContents.setZoomFactor(1);
  const demo = await window.webContents.executeJavaScript(`(async () => {
    for (let attempt = 0; attempt < 100 && document.getElementById('load-demo').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (document.getElementById('load-demo').disabled) throw new Error('Examples did not load');
    window.confirm = () => false;
    document.getElementById('load-demo').click();
    const canceled = document.getElementById('profile').value;
    window.confirm = () => true;
    document.getElementById('load-demo').click();
    return {
      canceled,
      profile: document.getElementById('profile').value,
      job: document.getElementById('job').value,
      draft: document.getElementById('draft-content').value,
      scenarios: document.getElementById('demo-case').options.length
    };
  })()`);
  assert.equal(demo.canceled, 'Synthetic engineer at Example Co.');
  assert.match(demo.profile, /Mina Vale/);
  assert.match(demo.job, /Adult Learning Content Designer/);
  assert.equal(demo.draft, '# Synthetic resume');
  assert.equal(demo.scenarios, 20);
  const suggestions = await window.webContents.executeJavaScript(`(async () => {
    const profile = document.getElementById('profile');
    const button = document.getElementById('suggest-targets');
    const original = profile.value;
    const wait = async () => {
      for (let attempt = 0; attempt < 100 && button.disabled; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (button.disabled) throw new Error('Suggestion request did not complete');
    };
    button.focus();
    button.click();
    profile.focus();
    profile.value += ' Changed.';
    profile.dispatchEvent(new Event('input'));
    await wait();
    const staleMessage = document.getElementById('status').textContent;
    const staleCount = document.querySelectorAll('.suggestion').length;
    const focusAfterMove = document.activeElement.id;
    profile.value = original;
    profile.dispatchEvent(new Event('input'));
    button.focus();
    button.click();
    await wait();
    const focusAfterRequest = document.activeElement.id;
    const rows = document.querySelectorAll('.suggestion');
    if (rows.length !== 2) throw new Error(document.getElementById('status').textContent);
    const duplicateDisabled = rows[0].querySelector('button').disabled;
    rows[1].querySelector('button').focus();
    rows[1].querySelector('button').click();
    return {
      staleMessage,
      staleCount,
      focusAfterMove,
      focusAfterRequest,
      duplicateDisabled,
      addedDisabled: document.querySelectorAll('.suggestion')[1].querySelector('button').disabled,
      focusAfterAdd: document.activeElement.id,
      targets: [...document.querySelectorAll('#target-list li span')].map((item) => item.textContent)
    };
  })()`);
  assert.match(suggestions.staleMessage, /changed while generating/);
  assert.equal(suggestions.staleCount, 0);
  assert.equal(suggestions.focusAfterMove, 'profile');
  assert.equal(suggestions.focusAfterRequest, 'suggest-targets');
  assert.equal(suggestions.duplicateDisabled, true);
  assert.equal(suggestions.addedDisabled, true);
  assert.equal(suggestions.focusAfterAdd, 'suggest-targets');
  assert.deepEqual(suggestions.targets, ['Instructional Designer', 'Learning Facilitator', 'Workshop Facilitator']);
  window.webContents.reload();
  await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
  const savedTargets = await window.webContents.executeJavaScript("[...document.querySelectorAll('#target-list li span')].map(item => item.textContent)");
  assert.deepEqual(savedTargets, suggestions.targets);
  const generated = await window.webContents.executeJavaScript(`(async () => {
    const profile = document.getElementById('profile');
    const button = document.getElementById('generate');
    const original = profile.value;
    const before = document.getElementById('draft-select').options.length;
    const wait = async () => {
      for (let attempt = 0; attempt < 100 && button.disabled; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
      if (button.disabled) throw new Error('Draft generation did not complete');
    };
    button.click();
    profile.value += ' Changed.';
    profile.dispatchEvent(new Event('input'));
    await wait();
    const stale = document.getElementById('status').textContent;
    const afterStale = document.getElementById('draft-select').options.length;
    profile.value = original;
    profile.dispatchEvent(new Event('input'));
    button.click();
    await wait();
    return { before, afterStale, stale, content: document.getElementById('draft-content').value, target: document.getElementById('draft-target').value };
  })()`);
  assert.equal(generated.afterStale, generated.before);
  assert.match(generated.stale, /changed while generating/);
  assert.equal(generated.content, '# Generated synthetic resume');
  assert.equal(lastDraftInput.target, generated.target);
  const comparison = await window.webContents.executeJavaScript(`(async () => {
    const job = document.getElementById('job');
    const button = document.getElementById('compare');
    const original = job.value;
    const wait = async () => {
      for (let attempt = 0; attempt < 100 && button.disabled; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
      if (button.disabled) throw new Error('Comparison did not complete');
    };
    button.click();
    job.value += ' Changed.';
    job.dispatchEvent(new Event('input'));
    await wait();
    const stale = document.getElementById('status').textContent;
    const staleCards = document.querySelectorAll('#results .result-card').length;
    job.value = original;
    job.dispatchEvent(new Event('input'));
    button.click();
    await wait();
    const before = document.getElementById('results').textContent;
    const language = document.getElementById('setting-language');
    language.value = 'es-MX';
    language.dispatchEvent(new Event('change'));
    const translated = document.getElementById('results').textContent;
    language.value = 'en';
    language.dispatchEvent(new Event('change'));
    return { stale, staleCards, before, translated };
  })()`);
  assert.match(comparison.stale, /Inputs changed while comparing/);
  assert.equal(comparison.staleCards, 0);
  assert.match(comparison.before, /Synthetic comparison/);
  assert.match(comparison.translated, /Synthetic comparison/);
  assert.notEqual(comparison.translated, comparison.before);
  assert.deepEqual(lastComparisonInput.targets, savedTargets);
  const savedJob = await window.webContents.executeJavaScript(`(async () => {
    const fill = (id, value) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    fill('job-label', 'Furniture maker');
    fill('job-url', 'https://example.com/job/1');
    fill('job', 'Demo Workshop. Makes furniture. Posted June 1. Deadline July 1. 25 applicants. Requires woodworking.');
    document.getElementById('analyze-job').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('analyze-job').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!document.getElementById('job-analysis').textContent.includes('25 applicants')) throw new Error('Analysis missing');
    document.getElementById('save-job').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('save-job').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return { status: document.getElementById('status').textContent, count: document.getElementById('saved-job-select').options.length };
  })()`);
  assert.match(savedJob.status, /saved locally/i);
  assert.equal(savedJob.count, 1);
  assert.equal(await window.webContents.executeJavaScript("document.getElementById('tracking-form').disabled"), false);
  window.webContents.reload();
  await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
  const loadedJob = await window.webContents.executeJavaScript(`(async () => {
    for (let attempt = 0; attempt < 100 && !document.getElementById('job-analysis').textContent.includes('25 applicants'); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    window.confirm = () => true;
    document.getElementById('new-job').click();
    document.getElementById('load-job').click();
    return { url: document.getElementById('job-url').value, analysis: document.getElementById('job-analysis').textContent };
  })()`);
  assert.equal(loadedJob.url, 'https://example.com/job/1');
  assert.match(loadedJob.analysis, /June 1/);
  assert.match(loadedJob.analysis, /July 1/);
  assert.match(loadedJob.analysis, /25 applicants/);
  const tracking = await window.webContents.executeJavaScript(`(async () => {
    document.querySelector('[data-page="compare"]').click();
    const form = document.getElementById('tracking-form');
    const wait = async () => {
      for (let attempt = 0; attempt < 100 && form.disabled; attempt++) await new Promise((resolve) => setTimeout(resolve, 20));
      if (form.disabled) throw new Error('Tracking operation did not complete');
    };
    window.confirm = () => false;
    document.getElementById('mark-applied').click();
    const canceled = (await window.desktop.listJobs())[0].tracking.status;
    window.confirm = () => true;
    document.getElementById('mark-applied').focus();
    document.getElementById('mark-applied').click();
    await wait();
    const appliedFocus = document.activeElement.id;
    const now = new Date();
    const prefix = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-';
    const fill = (id, value, event = 'input') => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event(event));
    };
    fill('tracking-status', 'Interviewing', 'change');
    fill('applied-date', prefix + '04');
    fill('posted-date', prefix + '03');
    fill('deadline-date', prefix + '28');
    fill('followup-date', prefix + '10');
    document.getElementById('add-followup').click();
    fill('followup-date', prefix + '20');
    document.getElementById('add-followup').click();
    const remove = document.querySelector('#followup-list li:first-child button');
    remove.focus();
    remove.click();
    const followupFocus = document.activeElement.getAttribute('aria-label');
    fill('followup-date', prefix + '10');
    document.getElementById('add-followup').click();
    const dateFormat = document.getElementById('tracking-date-format').textContent;
    document.getElementById('save-tracking').click();
    await wait();
    document.querySelector('[data-page="analytics"]').click();
    const analytics = document.getElementById('analytics-content').textContent;
    document.querySelector('[data-page="calendar"]').click();
    const events = [...document.querySelectorAll('.calendar-event')].map((item) => item.textContent);
    const eventLabels = [...document.querySelectorAll('.calendar-event')].map((item) => item.getAttribute('aria-label'));
    document.querySelector('.calendar-event').click();
    const jobFocus = document.activeElement.tagName;
    return { canceled, appliedFocus, followupFocus, dateFormat, tracking: (await window.desktop.listJobs())[0].tracking, analytics, events, eventLabels, jobFocus };
  })()`);
  assert.equal(tracking.canceled, 'Saved');
  assert.equal(tracking.appliedFocus, 'undo-applied');
  assert.match(tracking.followupFocus, /Remove follow-up/);
  assert.equal(tracking.dateFormat, 'Date format: YYYY-MM-DD');
  assert.equal(tracking.tracking.status, 'Interviewing');
  assert.equal(tracking.tracking.followUps.length, 2);
  assert.match(tracking.analytics, /Applications confirmed/);
  assert.match(tracking.analytics, /Interviewing: 1/);
  assert.match(tracking.analytics, /Woodworking: 1 job/);
  assert.match(tracking.analytics, /25 applicants/);
  assert.equal(tracking.events.filter((item) => item.startsWith('Follow-up:')).length, 2);
  assert.equal(tracking.events.filter((item) => item.startsWith('Posted:')).length, 1);
  assert.equal(tracking.events.filter((item) => item.startsWith('Deadline:')).length, 1);
  assert.ok(tracking.eventLabels.every((label) => /^\d{4}-\d{2}-\d{2} · /.test(label)));
  assert.equal(tracking.jobFocus, 'H1');
  await window.webContents.executeJavaScript(`(async () => {
    document.getElementById('backup').click();
    for (let attempt = 0; attempt < 100 && !document.getElementById('status').textContent.includes('Backup exported'); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!document.getElementById('status').textContent.includes('Backup exported')) throw new Error(document.getElementById('status').textContent);
    document.getElementById('delete-job').click();
    for (let attempt = 0; attempt < 100 && !document.getElementById('status').textContent.includes('Saved job deleted'); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!document.getElementById('status').textContent.includes('Saved job deleted')) throw new Error(document.getElementById('status').textContent);
    document.getElementById('import').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('import').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!document.getElementById('status').textContent.includes('job library imported')) throw new Error(document.getElementById('status').textContent);
  })()`);
  const restoredJobs = await window.webContents.executeJavaScript('window.desktop.listJobs()');
  assert.equal(restoredJobs.length, 1);
  assert.deepEqual(restoredJobs[0].tracking, tracking.tracking);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  delete backup.savedJobs;
  backup.profile = 'Older backup profile';
  fs.writeFileSync(backupPath, JSON.stringify(backup));
  const legacy = await window.webContents.executeJavaScript(`(async () => {
    document.getElementById('import').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('import').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return { status: document.getElementById('status').textContent, profile: document.getElementById('profile').value, jobs: (await window.desktop.listJobs()).length };
  })()`);
  assert.match(legacy.status, /older backup/);
  assert.equal(legacy.profile, 'Older backup profile');
  assert.equal(legacy.jobs, 1);
  backup.profile = 'Should not be imported';
  backup.savedJobs = [{ id: 'invalid' }];
  fs.writeFileSync(backupPath, JSON.stringify(backup));
  const failedImport = await window.webContents.executeJavaScript(`(async () => {
    document.getElementById('import').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('import').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return { status: document.getElementById('status').textContent, profile: document.getElementById('profile').value, jobs: (await window.desktop.listJobs()).length, persistedProfile: JSON.parse(localStorage.getItem('job-spec-lens.v1')).profile };
  })()`);
  assert.match(failedImport.status, /Import failed/);
  assert.equal(failedImport.profile, 'Older backup profile');
  assert.equal(failedImport.persistedProfile, 'Older backup profile');
  assert.equal(failedImport.jobs, 1);
  const undone = await window.webContents.executeJavaScript(`(async () => {
    window.confirm = () => true;
    document.getElementById('undo-applied').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('tracking-form').disabled; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return (await window.desktop.listJobs())[0].tracking;
  })()`);
  assert.equal(undone.status, 'Saved');
  assert.equal(undone.appliedOn, '');
  assert.deepEqual(undone.followUps, tracking.tracking.followUps);
  const settings = await window.webContents.executeJavaScript(`(async () => {
    const change = (id, value) => {
      const element = document.getElementById(id);
      element.value = value;
      element.dispatchEvent(new Event('change'));
    };
    const fill = (id, value) => {
      const element = document.getElementById(id);
      element.value = value;
      element.dispatchEvent(new Event('input'));
    };
    change('setting-date', 'mdy');
    fill('deadline-date', 'invalid');
    change('setting-date', 'dmy');
    const rejected = { format: document.getElementById('setting-date').value, value: document.getElementById('deadline-date').value };
    fill('deadline-date', '02/28/2028');
    change('setting-date', 'dmy');
    const converted = document.getElementById('deadline-date').value;
    fill('followup-date', '29/02/2028');
    document.getElementById('add-followup').click();
    document.getElementById('save-tracking').click();
    for (let attempt = 0; attempt < 100 && document.getElementById('tracking-form').disabled; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
    change('setting-theme', 'dark');
    change('setting-number', 'hi-IN');
    change('setting-ai-language', 'interface');
    change('setting-language', 'es-MX');
    document.getElementById('suggest-targets').click();
    change('setting-language', 'ja-JP');
    for (let attempt = 0; attempt < 100 && document.getElementById('suggest-targets').disabled; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
    return {
      rejected, converted,
      stale: document.querySelectorAll('.suggestion').length,
      saved: (await window.desktop.listJobs())[0].tracking,
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      heading: document.querySelector('[data-page="settings"]').textContent
    };
  })()`);
  assert.deepEqual(settings.rejected, { format: 'mdy', value: 'invalid' });
  assert.equal(settings.converted, '28/02/2028');
  assert.equal(settings.saved.deadlineOn, '2028-02-28');
  assert.ok(settings.saved.followUps.includes('2028-02-29'));
  assert.equal(settings.stale, 0);
  assert.equal(lastSuggestedInput.outputLanguage, 'es-MX');
  assert.equal(settings.lang, 'ja-JP');
  assert.equal(settings.theme, 'dark');
  assert.doesNotMatch(settings.heading, /Settings/);
  window.webContents.reload();
  await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
  const persistedSettings = await window.webContents.executeJavaScript(`({
    lang: document.documentElement.lang,
    theme: document.documentElement.dataset.theme,
    date: document.getElementById('setting-date').value,
    number: document.getElementById('setting-number').value,
    ai: document.getElementById('setting-ai-language').value,
    profile: document.getElementById('profile').value
  })`);
  assert.deepEqual(persistedSettings, { lang: 'ja-JP', theme: 'dark', date: 'dmy', number: 'hi-IN', ai: 'interface', profile: 'Older backup profile' });
  const footer = await window.webContents.executeJavaScript(`(() => {
    const source = 'UI translations are AI-generated and provided for convenience.';
    const select = document.getElementById('setting-language');
    return ['en', 'es-MX', 'fil-PH', 'ko-KR', 'hi-IN', 'zh-CN', 'ja-JP'].map(locale => {
      select.value = locale;
      select.dispatchEvent(new Event('change'));
      return {
        locale,
        actual: document.querySelector('.app-footer').textContent,
        expected: locale === 'en' ? source : TRANSLATIONS[locale][source]
      };
    });
  })()`);
  for (const entry of footer) assert.equal(entry.actual, entry.expected, entry.locale);
  fs.writeFileSync(backupPath, Buffer.alloc(20_000_000, 0x20));
  assert.equal(await window.webContents.executeJavaScript('(async () => (await window.desktop.importBackup()).length)()'), 20_000_000);
  fs.truncateSync(backupPath, 20_000_001);
  await assert.rejects(window.webContents.executeJavaScript('window.desktop.importBackup()'), /20 MB limit/);
  if (process.env.TEST_OLLAMA_MODELS === '1') {
    const selection = await window.webContents.executeJavaScript(`(async () => {
      document.getElementById('refresh-models').click();
      for (let attempt = 0; attempt < 150 && document.getElementById('refresh-models').disabled; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const select = document.getElementById('model-select');
      if (select.disabled || select.options.length < 2) throw new Error(document.getElementById('status').textContent);
      select.selectedIndex = 1;
      select.dispatchEvent(new Event('change'));
      return { selected: select.value, model: document.getElementById('model').value };
    })()`);
    assert.ok(selection.selected);
    assert.equal(selection.model, selection.selected);
    window.webContents.reload();
    await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
    assert.equal(await window.webContents.executeJavaScript("document.getElementById('model').value"), selection.selected);
    console.log('Live Ollama model discovery and selection persisted after reload.');
  }
  console.log('Desktop smoke test passed: persistence, job analysis, backup restore, and legacy backup safety.');
  app.quit();
}).catch((error) => {
  console.error(error);
  fs.rmSync(temporaryData, { recursive: true, force: true });
  app.exit(1);
});

app.on('will-quit', () => fs.rmSync(temporaryData, { recursive: true, force: true }));
