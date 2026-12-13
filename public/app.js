'use strict';

// Storage key from the app's earlier name; changing it would hide saved workspaces.
const KEY = 'job-spec-lens.v1';
const $ = (id) => document.getElementById(id);
const emptyState = () => ({ version: 1, profile: '', targets: [], model: 'llama3.2', job: '', jobLabel: '', jobUrl: '', jobId: '', drafts: [], settings: { ...Settings.defaults } });
let state;
let busy = false;
let recoveryRaw = null;
let workspaceRevision = 0;
let workspaceLocked = false;
let demoData = null;
let installedModels = [];
let modelListLoaded = false;
let busyFocus = null;

function isString(value, max) {
  return typeof value === 'string' && value.length <= max;
}

function validateState(value) {
  if (!value || value.version !== 1 || !isString(value.profile, 50000) ||
      !isString(value.model, 120) || !isString(value.job, 50000) ||
      !Array.isArray(value.targets) || value.targets.length > 12 ||
      !value.targets.every((item) => isString(item, 150) && item.trim() === item && item.length > 0) ||
      new Set(value.targets.map((item) => item.toLocaleLowerCase())).size !== value.targets.length ||
      !Array.isArray(value.drafts) || value.drafts.length > 500 ||
      !value.drafts.every((item) => item && isString(item.id, 100) && item.id &&
        isString(item.name, 150) && isString(item.target, 150) && isString(item.content, 100000)) ||
      new Set(value.drafts.map((item) => item.id)).size !== value.drafts.length ||
      !isString(value.jobLabel ?? '', 200) || !isString(value.jobUrl ?? '', 2048) ||
      !isString(value.jobId ?? '', 100)) {
    throw new Error('This is not a valid Job Lens backup.');
  }
  return { ...value, jobLabel: value.jobLabel ?? '', jobUrl: value.jobUrl ?? '', jobId: value.jobId ?? '', settings: Settings.normalize(value.settings) };
}

function t(message, values) {
  return I18n.t(message, state.settings.language, values);
}

function formatDate(value) {
  return Settings.formatDate(value, state.settings.dateFormat);
}

function formatNumber(value) {
  return Settings.formatNumber(value, state.settings.numberFormat);
}

function formatDateTime(value) {
  const date = new Date(value);
  return `${formatDate(Insights.localDate(date))} ${new Intl.DateTimeFormat(state.settings.language, { hour: '2-digit', minute: '2-digit' }).format(date)}`;
}

function aiLanguage() {
  return state.settings.aiLanguage === 'interface' ? state.settings.language : undefined;
}

function notify(message, error = false) {
  $('status').textContent = t(message);
  $('status').classList.toggle('error', error);
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    notify(t('Could not save your workspace locally: {error}. Export a backup now.', { error: error.message }), true);
    return false;
  }
}

function selectOptions(element, options, selected, placeholder) {
  element.replaceChildren();
  if (!options.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = t(placeholder);
    element.append(option);
  }
  for (const [value, label] of options) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    element.append(option);
  }
  element.value = options.some(([value]) => value === selected) ? selected : (options[0]?.[0] ?? '');
}

function render() {
  applySettings();
  $('profile').value = state.profile;
  $('model').value = state.model;
  $('job').value = state.job;
  $('job-label').value = state.jobLabel;
  $('job-url').value = state.jobUrl;
  $('model-select').value = installedModels.includes(state.model) ? state.model : '';
  renderTargets();
  renderDrafts();
  clearResults();
  clearSuggestions();
  jobs.clearAnalysis();
  tracking.reset();
  tracking.renderTracking();
}

function errorMessage(error) {
  return error?.message || String(error);
}

function restoreFocusIfLost(destination, previous = destination) {
  if (destination && destination.isConnected && !destination.disabled && !destination.closest('[hidden]') &&
      (document.activeElement === document.body || document.activeElement === previous)) destination.focus();
}

function setBusy(value) {
  busy = value;
  const controls = ['generate', 'compare', 'suggest-targets', 'analyze-job'].map($);
  if (value) busyFocus = controls.includes(document.activeElement) ? document.activeElement : null;
  controls.forEach((element) => { element.disabled = value; });
  if (!value) {
    restoreFocusIfLost(busyFocus);
    busyFocus = null;
  }
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

const { currentDraft, renderDrafts, resetSelection: resetDraftSelection } = createResumeView({
  $, getState: () => state, getRevision: () => workspaceRevision, isBusy: () => busy,
  setBusy, aiLanguage, t, notify, persist, selectOptions, errorMessage
});

const comparison = createComparisonView({
  $, getState: () => state, getRevision: () => workspaceRevision, isBusy: () => busy,
  setBusy, aiLanguage, t, notify, makeElement, errorMessage
});
const { clearResults } = comparison;

const { renderTargets, clearSuggestions } = createPositionsView({
  $, getState: () => state, getRevision: () => workspaceRevision, isBusy: () => busy,
  isLocked: () => workspaceLocked, setBusy, aiLanguage, t, notify, persist,
  selectOptions, formatNumber, makeElement, errorMessage, clearResults
});

const jobs = createJobsView({
  $, getState: () => state, getRevision: () => workspaceRevision, advanceRevision: () => { workspaceRevision++; },
  isBusy: () => busy, isLocked: () => workspaceLocked, setBusy, aiLanguage,
  getTracking: () => tracking, refreshInsights: () => { renderAnalytics(); renderCalendar(); },
  t, notify, persist, selectOptions, formatDateTime, makeElement, errorMessage, clearResults, restoreFocusIfLost
});

const tracking = createTrackingView({
  $, getState: () => state, getRevision: () => workspaceRevision, isLocked: () => workspaceLocked,
  isJobBusy: jobs.isJobBusy, setJobBusy: jobs.setJobBusy,
  getJobs: jobs.getJobs, setJobs: jobs.setJobs,
  refreshSavedJobs: jobs.refreshSavedJobs, renderAnalytics: () => renderAnalytics(), renderCalendar: () => renderCalendar(),
  t, notify, formatDate, makeElement, errorMessage, restoreFocusIfLost
});

function applySettings() {
  I18n.apply(state.settings.language);
  document.documentElement.dataset.theme = state.settings.theme;
  for (const [id, key] of [['setting-language', 'language'], ['setting-ai-language', 'aiLanguage'],
    ['setting-theme', 'theme'], ['setting-date', 'dateFormat'], ['setting-number', 'numberFormat']]) {
    $(id).value = state.settings[key];
  }
  if ($('model-select').options.length && !$('model-select').options[0].value) {
    $('model-select').options[0].textContent = t(installedModels.length ? 'Choose an installed model' : modelListLoaded ? 'No models installed' : 'Refresh to find models');
  }
  for (const id of ['applied-date', 'posted-date', 'deadline-date', 'followup-date']) {
    $(id).placeholder = Settings.datePatterns[state.settings.dateFormat];
  }
  $('tracking-date-format').textContent = `${t('Date format')}: ${Settings.datePatterns[state.settings.dateFormat]}`;
  const active = document.querySelector('.nav.active');
  if (active) $('page-name').textContent = active.textContent.replace(/^\d+\s*/, '').toUpperCase();
}

for (const [id, key] of [['setting-language', 'language'], ['setting-ai-language', 'aiLanguage'],
  ['setting-theme', 'theme'], ['setting-date', 'dateFormat'], ['setting-number', 'numberFormat']]) {
  $(id).addEventListener('change', () => {
    const previous = state.settings[key];
    const next = $(id).value;
    if (!Settings.choices[key].includes(next)) {
      $(id).value = previous;
      return notify('Invalid settings.', true);
    }
    if (key === 'dateFormat') {
      try {
        tracking.convertDateFormat(previous, next);
      } catch {
        $(id).value = previous;
        return notify('Fix invalid dates before changing the date format.', true);
      }
    }
    state.settings[key] = next;
    const saved = persist();
    applySettings();
    renderTargets();
    renderDrafts();
    tracking.renderTracking();
    jobs.renderJobAnalysis();
    renderAnalytics();
    renderCalendar();
    jobs.renderSelect();
    comparison.rerender();
    if (saved) notify('Settings saved.');
  });
}

const { renderAnalytics, renderCalendar } = createInsightsView({
  $, getJobs: jobs.getJobs, getLanguage: () => state.settings.language,
  t, formatDate, formatNumber, formatDateTime, makeElement, jobLink: jobs.jobLink
});

document.querySelectorAll('.nav').forEach((button) => {
  button.addEventListener('click', () => {
    const page = $(`${button.dataset.page}-page`);
    const changed = page.hidden;
    document.querySelectorAll('.nav').forEach((item) => {
      item.classList.toggle('active', item === button);
      if (item === button) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.querySelectorAll('.page').forEach((item) => { item.hidden = item !== page; });
    $('page-name').textContent = button.textContent.replace(/^\d+\s*/, '').toUpperCase();
    notify('');
    if (changed) {
      const heading = page.querySelector('h1');
      heading.tabIndex = -1;
      heading.focus();
    }
  });
});

for (const field of ['profile', 'model', 'job', 'jobLabel', 'jobUrl']) {
  const input = $(field === 'jobLabel' ? 'job-label' : field === 'jobUrl' ? 'job-url' : field);
  input.addEventListener('input', () => {
    state[field] = input.value;
    if (field === 'model') $('model-select').value = installedModels.includes(state.model) ? state.model : '';
    if (field === 'model' || field === 'profile') clearSuggestions();
    if (field === 'job') jobs.clearAnalysis();
    persist();
    clearResults();
  });
}

$('refresh-models').addEventListener('click', async () => {
  const focused = document.activeElement === $('refresh-models') ? $('refresh-models') : null;
  $('refresh-models').disabled = true;
  notify('Looking for installed Ollama models…');
  try {
    installedModels = await window.desktop.listModels();
    modelListLoaded = true;
    $('model-select').replaceChildren(new Option(t(installedModels.length ? 'Choose an installed model' : 'No models installed'), ''));
    for (const model of installedModels) $('model-select').add(new Option(model, model));
    $('model-select').disabled = workspaceLocked || !installedModels.length;
    $('model-select').value = installedModels.includes(state.model) ? state.model : '';
    notify(installedModels.length ? t('Found {count} installed model(s). Select one to use it.', { count: formatNumber(installedModels.length) }) : 'No installed models found. Install one with Ollama or enter a model name manually.');
  } catch (error) {
    installedModels = [];
    modelListLoaded = false;
    $('model-select').replaceChildren(new Option(t('Refresh to find models'), ''));
    $('model-select').disabled = true;
    notify(t('Could not list models: {error}', { error: errorMessage(error) }), true);
  } finally {
    $('refresh-models').disabled = workspaceLocked;
    restoreFocusIfLost(focused);
  }
});

$('model-select').addEventListener('change', () => {
  if (!$('model-select').value) return;
  state.model = $('model-select').value;
  $('model').value = state.model;
  clearSuggestions();
  persist();
  clearResults();
});

$('load-demo').addEventListener('click', () => {
  const example = demoData?.cases.find((item) => item.id === $('demo-case').value);
  const profile = demoData?.profiles.find((item) => item.id === example?.profile_id);
  const job = demoData?.jobs.find((item) => item.id === example?.job_id);
  if (!profile || !job) return notify('This example is unavailable.', true);
  if (!confirm(t('Replace your current profile, targets, and job posting with fictional data? Saved drafts will remain. Export a backup first if needed.'))) return;
  state.profile = profile.profile;
  state.targets = [...profile.targets];
  state.job = job.text;
  state.jobId = '';
  state.jobLabel = '';
  state.jobUrl = '';
  workspaceRevision++;
  const saved = persist();
  render();
  if (saved) notify('Fictional example loaded. Existing drafts were kept.');
});

$('backup').addEventListener('click', async () => {
  try {
    const content = recoveryRaw ?? JSON.stringify({ ...state, savedJobs: await window.desktop.listJobs() }, null, 2);
    if (await window.desktop.saveFile({ kind: 'backup', content })) notify(recoveryRaw ? 'Raw workspace exported; it does not include saved jobs.' : 'Backup exported. It may contain private information.');
  } catch (error) { notify(t('Backup failed: {error}', { error: errorMessage(error) }), true); }
});

$('import').addEventListener('click', async () => {
  if (busy || jobs.isJobBusy()) return notify('Wait for the current operation to finish before importing.', true);
  if (!confirm(t('Importing replaces your workspace and, if the backup contains saved jobs, your job library. Export a backup first if you want to keep them. Continue?'))) return;
  const focused = document.activeElement === $('import') ? $('import') : null;
  const controls = [...document.querySelectorAll('.page input, .page textarea, .page select, .page button, #backup, #import')];
  const previouslyDisabled = controls.map((element) => element.disabled);
  controls.forEach((element) => { element.disabled = true; });
  let success = false;
  try {
    const data = await window.desktop.importBackup();
    if (data === null) return;
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid workspace backup.');
    const { savedJobs: importedJobs, ...workspace } = parsed;
    const imported = validateState(workspace);
    const previousStorage = localStorage.getItem(KEY);
    localStorage.setItem(KEY, JSON.stringify(imported));
    try {
      if (importedJobs !== undefined) await window.desktop.replaceJobs(importedJobs);
    } catch (error) {
      try {
        if (previousStorage === null) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, previousStorage);
      } catch (restoreError) {
        throw new Error(`Job import failed: ${errorMessage(error)}. Could not restore the previous local workspace: ${errorMessage(restoreError)}.`);
      }
      throw error;
    }
    state = imported;
    workspaceRevision++;
    resetDraftSelection();
    recoveryRaw = null;
    workspaceLocked = false;
    success = true;
    render();
    await jobs.refreshSavedJobs(state.jobId);
    jobs.restoreSavedAnalysis();
    notify(importedJobs === undefined ? 'Workspace imported. This older backup did not include saved jobs, so the existing library was kept.' : 'Workspace and job library imported.');
  } catch (error) { notify(t(success ? 'Backup imported, but jobs could not be reloaded: {error}' : 'Import failed: {error}', { error: errorMessage(error) }), true); }
  finally {
    controls.forEach((element, index) => { element.disabled = success ? false : previouslyDisabled[index]; });
    if (success) {
      $('model-select').disabled = !installedModels.length;
      $('demo-case').disabled = !demoData;
      $('load-demo').disabled = !demoData;
      $('delete-draft').disabled = !currentDraft();
      setBusy(busy);
    }
    restoreFocusIfLost(focused);
  }
});

try {
  const stored = localStorage.getItem(KEY);
  state = stored ? validateState(JSON.parse(stored)) : emptyState();
  render();
} catch (error) {
  try { recoveryRaw = localStorage.getItem(KEY); } catch { recoveryRaw = null; }
  state = emptyState();
  render();
  workspaceLocked = true;
  document.querySelectorAll('.page input, .page textarea, .page select, .page button').forEach((element) => { element.disabled = true; });
  notify(t('Could not load the saved workspace: {error}. Editing is disabled to protect your data. Export the raw backup or import a valid backup.', { error: errorMessage(error) }), true);
}

window.desktop.getDemoData().then((data) => {
  demoData = data;
  const profiles = new Map(data.profiles.map((profile) => [profile.id, profile]));
  const jobs = new Map(data.jobs.map((job) => [job.id, job]));
  selectOptions($('demo-case'), data.cases.map((item) => [item.id, `${profiles.get(item.profile_id).name} · ${jobs.get(item.job_id).title}`]), '', 'No examples available');
  $('demo-case').disabled = workspaceLocked || !data.cases.length;
  $('load-demo').disabled = workspaceLocked || !data.cases.length;
}).catch((error) => notify(t('Could not load fictional examples: {error}', { error: errorMessage(error) }), true));

jobs.refreshSavedJobs(state.jobId).then(jobs.restoreSavedAnalysis)
  .catch((error) => notify(t('Could not load saved jobs: {error}', { error: errorMessage(error) }), true));
