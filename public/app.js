'use strict';

const KEY = 'job-spec-lens.v1';
const $ = (id) => document.getElementById(id);
const emptyState = () => ({ version: 1, profile: '', targets: [], model: 'llama3.2', job: '', jobLabel: '', jobUrl: '', jobId: '', drafts: [], settings: { ...Settings.defaults } });
let state;
let selectedDraft = '';
let busy = false;
let recoveryRaw = null;
let workspaceRevision = 0;
let workspaceLocked = false;
let demoData = null;
let installedModels = [];
let modelListLoaded = false;
let suggestions = [];
let savedJobs = [];
let jobAnalysis = null;
let jobBusy = false;
let trackingDraft = null;
let trackingJobId = '';
let dateEdits = { appliedOn: '', postedOn: '', deadlineOn: '' };
let currentComparison = null;
const currentMonth = new Date();
let calendarMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);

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
    throw new Error('This is not a valid Job Spec Lens backup.');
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

function currentDraft() {
  return state.drafts.find((draft) => draft.id === selectedDraft);
}

function renderTargets() {
  $('target-count').textContent = `${formatNumber(state.targets.length)} / ${formatNumber(12)}`;
  $('target-list').replaceChildren();
  for (const target of state.targets) {
    const row = document.createElement('li');
    const title = document.createElement('span');
    const remove = document.createElement('button');
    title.textContent = target;
    remove.type = 'button';
    remove.className = 'link-button danger';
    remove.textContent = t('Remove');
    remove.setAttribute('aria-label', t('Remove {name}', { name: target }));
    remove.addEventListener('click', () => {
      state.targets = state.targets.filter((item) => item !== target);
      persist();
      clearResults();
      renderTargets();
    });
    row.append(title, remove);
    $('target-list').append(row);
  }
  selectOptions($('draft-target'), state.targets.map((item) => [item, item]), $('draft-target').value, 'Add a target position first');
  renderSuggestions();
}

function renderDrafts() {
  selectOptions($('draft-select'), state.drafts.map((draft) => [draft.id, `${draft.name || t('Untitled')} · ${draft.target}`]), selectedDraft, 'No saved drafts');
  selectedDraft = $('draft-select').value;
  const draft = currentDraft();
  $('draft-editor').hidden = !draft;
  $('no-drafts').hidden = !!draft;
  $('delete-draft').disabled = !draft;
  if (draft) {
    $('draft-name').value = draft.name;
    $('draft-content').value = draft.content;
  }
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
  jobAnalysis = null;
  renderJobAnalysis();
  trackingDraft = null;
  trackingJobId = '';
  renderTracking();
}

function clearResults() {
  currentComparison = null;
  $('results').replaceChildren();
}

function errorMessage(error) {
  return error?.message || String(error);
}

function setBusy(value) {
  busy = value;
  $('generate').disabled = value;
  $('compare').disabled = value;
  $('suggest-targets').disabled = value;
  $('analyze-job').disabled = value;
}

function createDraft(target, content) {
  if (state.drafts.length >= 500) throw new Error('The workspace has reached the 500-draft limit.');
  const draft = { id: crypto.randomUUID(), name: `${target} ${t('draft')}`, target, content };
  state.drafts.unshift(draft);
  selectedDraft = draft.id;
  const saved = persist();
  renderDrafts();
  return saved;
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function syncDateEdits() {
  for (const key of ['appliedOn', 'postedOn', 'deadlineOn']) {
    dateEdits[key] = trackingDraft ? formatDate(trackingDraft[key]) : '';
  }
}

function collectTracking() {
  const result = structuredClone(trackingDraft);
  try {
    for (const key of ['appliedOn', 'postedOn', 'deadlineOn']) result[key] = Settings.parseDate(dateEdits[key], state.settings.dateFormat);
  } catch {
    throw new Error(t('Invalid date. Use {format}.', { format: Settings.datePatterns[state.settings.dateFormat] }));
  }
  return result;
}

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
    if (key === 'dateFormat' && trackingDraft) {
      try {
        const dates = Object.fromEntries(Object.entries(dateEdits).map(([field, value]) => [field, Settings.parseDate(value, previous)]));
        const followup = Settings.parseDate($('followup-date').value, previous);
        for (const [field, value] of Object.entries(dates)) dateEdits[field] = Settings.formatDate(value, next);
        $('followup-date').value = Settings.formatDate(followup, next);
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
    renderTracking();
    renderJobAnalysis();
    renderAnalytics();
    renderCalendar();
    selectOptions($('saved-job-select'), savedJobs.map((job) => [job.id, job.label]), $('saved-job-select').value || state.jobId, 'No saved jobs');
    if (currentComparison) renderResults(currentComparison);
    if (saved) notify('Settings saved.');
  });
}

function renderJobAnalysis() {
  const container = $('job-analysis');
  container.replaceChildren();
  if (!jobAnalysis) return;
  const result = jobAnalysis.result;
  container.append(makeElement('h3', t('Extracted job details'), 'suggestion-heading'),
    makeElement('p', t('Analyzed {date}. Check all interpretations against the quotes; counts may change over time.', { date: formatDateTime(jobAnalysis.analyzedAt) }), 'hint'));
  const fields = [
    ['Company', result.company], ['About the company', result.company_about],
    ['Date posted', result.posted_date], ['Application deadline', result.deadline],
    ['Applicant count', result.applicant_count], ['Required experience', result.required_experience],
    ['Preferred experience', result.preferred_experience], ['Required skills', result.required_skills],
    ['Preferred skills', result.preferred_skills]
  ];
  for (const [label, value] of fields) {
    const block = makeElement('div', '', 'evidence');
    block.append(makeElement('strong', t(label).toUpperCase()));
    const items = Array.isArray(value) ? value : value ? [value] : [];
    if (!items.length) block.append(makeElement('p', t('Not found in the posting.')));
    for (const item of items) {
      block.append(makeElement('p', item.value), makeElement('p', t('Source: “{value}”', { value: item.quote }), 'hint'));
    }
    container.append(block);
  }
}

async function refreshSavedJobs(selected = $('saved-job-select').value || state.jobId) {
  savedJobs = await window.desktop.listJobs();
  selectOptions($('saved-job-select'), savedJobs.map((job) => [job.id, job.label]), selected, 'No saved jobs');
  renderAnalytics();
  renderCalendar();
}

function restoreSavedAnalysis() {
  const job = savedJobs.find((item) => item.id === state.jobId);
  jobAnalysis = job && job.text === state.job ? job.analysis : null;
  renderJobAnalysis();
  trackingDraft = job ? structuredClone(job.tracking) : null;
  trackingJobId = job?.id || '';
  syncDateEdits();
  renderTracking();
}

function renderTracking() {
  const job = savedJobs.find((item) => item.id === state.jobId);
  const form = $('tracking-form');
  form.disabled = workspaceLocked || !job || jobBusy;
  $('tracking-job-name').textContent = job ? t('Tracking: {name}', { name: job.label }) : t('Save or load a job to track it.');
  if (!job) return;
  if (trackingJobId !== job.id || !trackingDraft) {
    trackingDraft = structuredClone(job.tracking);
    trackingJobId = job.id;
    syncDateEdits();
  }
  const applied = trackingDraft.status !== 'Saved';
  $('tracking-summary').textContent = t(applied ? 'Application confirmed by you.' : 'No application has been recorded for this job.');
  $('mark-applied').hidden = applied;
  $('undo-applied').hidden = !applied;
  $('applied-fields').hidden = !applied;
  $('tracking-status').value = applied ? trackingDraft.status : 'Applied';
  $('applied-date').value = dateEdits.appliedOn;
  $('posted-date').value = dateEdits.postedOn;
  $('deadline-date').value = dateEdits.deadlineOn;
  $('followup-list').replaceChildren();
  for (const date of trackingDraft.followUps) {
    const row = makeElement('li', '');
    const remove = makeElement('button', t('Remove'), 'link-button danger');
    remove.type = 'button';
    remove.setAttribute('aria-label', t('Remove follow-up {date}', { date: formatDate(date) }));
    remove.addEventListener('click', () => {
      trackingDraft.followUps = trackingDraft.followUps.filter((item) => item !== date);
      renderTracking();
    });
    row.append(makeElement('span', formatDate(date)), remove);
    $('followup-list').append(row);
  }
}

function openWorkingJob(job) {
  if (state.job && !confirm(t('Replace the current working job? Changes not saved to the library or tracking will be lost.'))) return false;
  state.job = job.text;
  state.jobLabel = job.label;
  state.jobUrl = job.url;
  state.jobId = job.id;
  workspaceRevision++;
  $('job').value = state.job;
  $('job-label').value = state.jobLabel;
  $('job-url').value = state.jobUrl;
  jobAnalysis = job.analysis;
  trackingDraft = structuredClone(job.tracking);
  trackingJobId = job.id;
  syncDateEdits();
  $('followup-date').value = '';
  renderJobAnalysis();
  renderTracking();
  clearResults();
  if (persist()) notify('Saved job loaded.');
  return true;
}

function jobLink(jobId, text) {
  const button = makeElement('button', text, 'link-button');
  button.type = 'button';
  button.addEventListener('click', () => {
    const job = savedJobs.find((item) => item.id === jobId);
    if (!job) return notify('This saved job no longer exists.', true);
    if (openWorkingJob(job)) document.querySelector('[data-page="compare"]').click();
  });
  return button;
}

function renderAnalytics() {
  const content = $('analytics-content');
  content.replaceChildren();
  const summary = Insights.summarize(savedJobs);
  const stats = makeElement('div', '', 'analytics-stats');
  const applied = summary.total - summary.statusCounts.Saved;
  for (const [label, value] of [['Saved jobs', summary.total], ['Applications confirmed', applied], ['Deadlines in next 30 days', summary.upcoming.length]]) {
    const card = makeElement('div', '', 'card stat');
    card.append(makeElement('strong', formatNumber(value)), makeElement('p', t(label)));
    stats.append(card);
  }
  content.append(stats);
  const statuses = makeElement('section', '', 'card');
  statuses.append(makeElement('h2', t('Application statuses')));
  const statusList = makeElement('ul', '', 'analytics-list');
  for (const status of Insights.statuses) statusList.append(makeElement('li', `${t(status)}: ${formatNumber(summary.statusCounts[status])}`));
  statuses.append(statusList);
  content.append(statuses);

  const deadlines = makeElement('section', '', 'card');
  deadlines.append(makeElement('h2', t('Upcoming deadlines')), makeElement('p', t('Today and the next 29 days, based on dates you entered.')));
  const deadlineList = makeElement('ul', '', 'analytics-list');
  if (!summary.upcoming.length) deadlineList.append(makeElement('li', t('No upcoming deadlines recorded.')));
  for (const item of summary.upcoming) {
    const row = makeElement('li', `${formatDate(item.date)} · `);
    row.append(jobLink(item.jobId, item.label));
    deadlineList.append(row);
  }
  deadlines.append(deadlineList);
  content.append(deadlines);

  const skills = makeElement('section', '', 'card');
  skills.append(makeElement('h2', t('Frequently mentioned required skills')),
    makeElement('p', t('Counts are based on saved AI extractions. Matching ignores capitalization and extra spaces, but does not merge synonyms.')));
  const skillList = makeElement('ul', '', 'analytics-list');
  if (!summary.skills.length) skillList.append(makeElement('li', t('No extracted required skills saved yet.')));
  for (const skill of summary.skills) skillList.append(makeElement('li', t(skill.jobs === 1 ? '{name}: {count} job' : '{name}: {count} jobs', { name: skill.label, count: formatNumber(skill.jobs) })));
  skills.append(skillList);
  content.append(skills);

  const applicants = makeElement('section', '', 'card');
  applicants.append(makeElement('h2', t('Applicant-count reports')),
    makeElement('p', t('{count} of {total} saved jobs have a stated count in their saved extraction. Counts are not summed and may be outdated; review their sources.', { count: formatNumber(summary.applicantReports.length), total: formatNumber(summary.total) })));
  const reports = makeElement('ul', '', 'analytics-list');
  if (!summary.applicantReports.length) reports.append(makeElement('li', t('No explicit applicant counts saved.')));
  for (const item of summary.applicantReports) {
    const row = makeElement('li', '');
    row.append(jobLink(item.jobId, item.label), makeElement('p', t('{value} · analyzed {date}', { value: item.value, date: formatDateTime(item.analyzedAt) })),
      makeElement('p', t('Source: “{value}”', { value: item.quote }), 'hint'));
    reports.append(row);
  }
  applicants.append(reports);
  content.append(applicants);
}

function renderCalendar() {
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  $('calendar-month').textContent = calendarMonth.toLocaleDateString(state.settings.language, { month: 'long', year: 'numeric' });
  const grid = $('calendar-grid');
  grid.replaceChildren();
  for (let day = 0; day < 7; day++) grid.append(makeElement('div', new Intl.DateTimeFormat(state.settings.language, { weekday: 'short' }).format(new Date(2023, 0, day + 1)), 'calendar-weekday'));
  for (let index = 0; index < new Date(year, month, 1).getDay(); index++) grid.append(makeElement('div', ''));
  const events = Insights.calendarEvents(savedJobs, year, month + 1);
  const days = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= days; day++) {
    const date = Insights.localDate(new Date(year, month, day));
    const cell = makeElement('div', '', 'calendar-day');
    cell.setAttribute('aria-label', formatDate(date));
    cell.append(makeElement('strong', formatNumber(day)));
    for (const event of events.filter((item) => item.date === date)) {
      const link = jobLink(event.jobId, `${t(event.type)}: ${event.label}`);
      link.className = 'calendar-event';
      cell.append(link);
    }
    grid.append(cell);
  }
}

function clearSuggestions() {
  suggestions = [];
  renderSuggestions();
}

function renderSuggestions() {
  const container = $('suggestions');
  container.replaceChildren();
  if (!suggestions.length) return;
  const heading = makeElement('h3', t('Review suggested positions'), 'suggestion-heading');
  container.append(heading, makeElement('p', t('Suggestions are AI-generated ideas, not a guarantee of qualification. Verify the reasoning.'), 'hint'));
  for (const suggestion of suggestions) {
    const row = makeElement('div', '', 'suggestion');
    const info = makeElement('div', '');
    info.append(makeElement('strong', suggestion.title), makeElement('p', suggestion.reason),
      makeElement('p', t('Profile: “{value}”', { value: suggestion.profile_quote }), 'hint'));
    const add = makeElement('button', '', 'secondary small');
    add.type = 'button';
    const exists = state.targets.some((target) => target.toLocaleLowerCase() === suggestion.title.toLocaleLowerCase());
    add.textContent = t(exists ? 'Added' : 'Add position');
    add.disabled = exists || state.targets.length >= 12 || workspaceLocked;
    add.setAttribute('aria-label', t('Add {name}', { name: suggestion.title }));
    add.addEventListener('click', () => {
      if (state.targets.length >= 12 || state.targets.some((target) => target.toLocaleLowerCase() === suggestion.title.toLocaleLowerCase())) return;
      state.targets.push(suggestion.title);
      const saved = persist();
      clearResults();
      renderTargets();
      if (saved) notify('Target position added.');
    });
    row.append(info, add);
    container.append(row);
  }
}

function renderResults(result) {
  currentComparison = result;
  const results = $('results');
  results.replaceChildren();
  results.append(makeElement('p', t('Confidence is the model’s subjective assessment of the available evidence, not a calibrated probability or a prediction of hiring success. Verify all interpretations and quotes.'), 'result-note'));
  const recommendation = makeElement('article', '', 'result-card');
  recommendation.append(makeElement('h3', result.recommended_target ? t('Suggested starting point: {name}', { name: result.recommended_target }) : t('No clear starting point')),
    makeElement('p', result.recommendation_reason));
  results.append(recommendation);
  result.assessments.forEach((item) => {
    const card = makeElement('article', '', 'result-card');
    const header = makeElement('div', '', 'result-header');
    header.append(makeElement('h3', item.target), makeElement('span', t('{match} match · {confidence} confidence', { match: t(item.match), confidence: t(item.confidence) }), 'badge'));
    card.append(header, makeElement('p', item.summary));
    card.append(makeElement('h4', t('Supporting evidence')));
    if (!item.evidence.length) card.append(makeElement('p', t('No supporting evidence cited.')));
    for (const evidence of item.evidence) {
      const block = makeElement('div', '', 'evidence');
      block.append(makeElement('strong', t('JOB POSTING')), makeElement('p', evidence.job_quote),
        makeElement('strong', t('YOUR PROFILE')), makeElement('p', evidence.profile_quote));
      card.append(block);
    }
    card.append(makeElement('h4', t('Not demonstrated / unclear')));
    if (!item.gaps.length) card.append(makeElement('p', t('No gaps cited. This does not mean there are none.')));
    for (const gap of item.gaps) {
      const block = makeElement('div', '', 'evidence');
      block.append(makeElement('strong', t('JOB POSTING')), makeElement('p', gap.job_quote),
        makeElement('strong', t('ASSESSMENT')), makeElement('p', gap.note));
      card.append(block);
    }
    results.append(card);
  });
}

document.querySelectorAll('.nav').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.nav').forEach((item) => {
      item.classList.toggle('active', item === button);
      if (item === button) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.querySelectorAll('.page').forEach((page) => { page.hidden = page.id !== `${button.dataset.page}-page`; });
    $('page-name').textContent = button.textContent.replace(/^\d+\s*/, '').toUpperCase();
    notify('');
  });
});

for (const field of ['profile', 'model', 'job', 'jobLabel', 'jobUrl']) {
  const input = $(field === 'jobLabel' ? 'job-label' : field === 'jobUrl' ? 'job-url' : field);
  input.addEventListener('input', () => {
    state[field] = input.value;
    if (field === 'model') $('model-select').value = installedModels.includes(state.model) ? state.model : '';
    if (field === 'model' || field === 'profile') clearSuggestions();
    if (field === 'job') {
      jobAnalysis = null;
      renderJobAnalysis();
    }
    persist();
    clearResults();
  });
}

$('refresh-models').addEventListener('click', async () => {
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

$('target-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const target = $('target-input').value.trim();
  if (!target) return notify('Enter a target position.', true);
  if (state.targets.length >= 12) return notify('You can add up to 12 target positions.', true);
  if (state.targets.some((item) => item.toLocaleLowerCase() === target.toLocaleLowerCase())) return notify('That target position already exists.', true);
  state.targets.push(target);
  $('target-input').value = '';
  const saved = persist();
  clearResults();
  renderTargets();
  if (saved) notify('Target position added.');
});

$('suggest-targets').addEventListener('click', async () => {
  if (busy) return;
  const input = { model: state.model, profile: state.profile, outputLanguage: aiLanguage() };
  const revision = workspaceRevision;
  setBusy(true);
  clearSuggestions();
  notify('Finding possible positions locally. This may take a few minutes.');
  try {
    const result = await window.desktop.suggestTargets(input);
    if (revision !== workspaceRevision || input.profile !== state.profile || input.model !== state.model || input.outputLanguage !== aiLanguage()) {
      notify('Profile or model changed while generating suggestions. Try again.', true);
      return;
    }
    suggestions = result;
    renderSuggestions();
    notify(result.length ? 'Review the suggestions and add any positions you want to pursue.' : 'The model could not suggest positions from this profile. Add more detail or enter positions manually.');
  } catch (error) { notify(errorMessage(error), true); }
  finally { setBusy(false); }
});

$('blank-draft').addEventListener('click', () => {
  const target = $('draft-target').value;
  if (!target) return notify('Add a target position first.', true);
  try {
    if (createDraft(target, '')) notify('Blank draft created.');
  } catch (error) { notify(errorMessage(error), true); }
});

$('generate').addEventListener('click', async () => {
  if (busy) return;
  const input = { model: state.model, profile: state.profile, target: $('draft-target').value, outputLanguage: aiLanguage() };
  const revision = workspaceRevision;
  setBusy(true);
  notify('Generating locally. This may take a few minutes.');
  try {
    const content = await window.desktop.generateDraft(input);
    if (revision !== workspaceRevision || input.profile !== state.profile ||
        input.model !== state.model || input.outputLanguage !== aiLanguage() || !state.targets.includes(input.target)) {
      notify('Profile, model, or target changed while generating. Generate the draft again.', true);
      return;
    }
    if (createDraft(input.target, content)) notify('Draft saved locally. Review every claim before using it.');
  } catch (error) { notify(errorMessage(error), true); }
  finally { setBusy(false); }
});

$('draft-select').addEventListener('change', () => {
  selectedDraft = $('draft-select').value;
  renderDrafts();
});

$('draft-name').addEventListener('input', () => {
  const draft = currentDraft();
  if (!draft) return;
  draft.name = $('draft-name').value;
  persist();
  const option = $('draft-select').selectedOptions[0];
  if (option) option.textContent = `${draft.name || t('Untitled')} · ${draft.target}`;
});

$('draft-content').addEventListener('input', () => {
  const draft = currentDraft();
  if (!draft) return;
  draft.content = $('draft-content').value;
  persist();
});

$('delete-draft').addEventListener('click', () => {
  const draft = currentDraft();
  if (!draft || !confirm(t('Delete "{name}"? This cannot be undone.', { name: draft.name || t('Untitled') }))) return;
  state.drafts = state.drafts.filter((item) => item.id !== draft.id);
  selectedDraft = '';
  const saved = persist();
  renderDrafts();
  if (saved) notify('Draft deleted.');
});

$('analyze-job').addEventListener('click', async () => {
  if (busy) return;
  const input = { model: state.model, job: state.job, outputLanguage: aiLanguage() };
  const revision = workspaceRevision;
  setBusy(true);
  notify('Extracting job details locally. This may take a few minutes.');
  try {
    const result = await window.desktop.analyzeJob(input);
    if (revision !== workspaceRevision || input.job !== state.job || input.model !== state.model || input.outputLanguage !== aiLanguage()) {
      notify('Job text or model changed while extracting details. Try again.', true);
      return;
    }
    jobAnalysis = { result, analyzedAt: new Date().toISOString() };
    renderJobAnalysis();
    notify('Review the extracted details, then save the job to keep them.');
  } catch (error) { notify(errorMessage(error), true); }
  finally { setBusy(false); }
});

$('save-job').addEventListener('click', async () => {
  if (jobBusy) return;
  if (!state.jobLabel.trim() || !state.job.trim()) return notify('Enter a job name and paste the job posting before saving.', true);
  jobBusy = true;
  const input = { id: state.jobId || null, label: state.jobLabel.trim(), url: state.jobUrl.trim(), text: state.job, analysis: jobAnalysis };
  const revision = workspaceRevision;
  $('save-job').disabled = true;
  let savedToLibrary = false;
  try {
    const saved = await window.desktop.saveJob(input);
    savedToLibrary = true;
    if (revision !== workspaceRevision) {
      await refreshSavedJobs(saved.id);
      notify('Job saved in the library. Your working job changed during the save.');
      return;
    }
    state.jobId = saved.id;
    const changed = input.text !== state.job || input.label !== state.jobLabel.trim() ||
      input.url !== state.jobUrl.trim() || input.analysis !== jobAnalysis;
    const workspaceSaved = persist();
    await refreshSavedJobs(saved.id);
    renderTracking();
    if (workspaceSaved) notify(changed ? 'Job saved, but newer edits are not yet saved to the library.' : 'Job saved locally. Save again after further changes.');
  } catch (error) { notify(t(savedToLibrary ? 'Job was saved, but the library could not be refreshed: {error}' : 'Could not save job: {error}', { error: errorMessage(error) }), true); }
  finally { jobBusy = false; $('save-job').disabled = workspaceLocked; renderTracking(); }
});

$('load-job').addEventListener('click', () => {
  const job = savedJobs.find((item) => item.id === $('saved-job-select').value);
  if (!job) return notify('Choose a saved job first.', true);
  openWorkingJob(job);
});

$('new-job').addEventListener('click', () => {
  if (state.job && !confirm(t('Clear the current working job? Changes not saved to the library or tracking will be lost.'))) return;
  state.job = '';
  state.jobLabel = '';
  state.jobUrl = '';
  state.jobId = '';
  workspaceRevision++;
  $('job').value = '';
  $('job-label').value = '';
  $('job-url').value = '';
  jobAnalysis = null;
  trackingDraft = null;
  trackingJobId = '';
  renderJobAnalysis();
  renderTracking();
  clearResults();
  if (persist()) notify('Ready for a new job.');
});

$('delete-job').addEventListener('click', async () => {
  if (jobBusy) return;
  const job = savedJobs.find((item) => item.id === $('saved-job-select').value);
  if (!job) return notify('Choose a saved job first.', true);
  if (!confirm(t('Delete saved job "{name}"? This cannot be undone.', { name: job.label }))) return;
  jobBusy = true;
  try {
    await window.desktop.deleteJob(job.id);
    if (state.jobId === job.id) {
      state.jobId = '';
      trackingDraft = null;
      trackingJobId = '';
      renderTracking();
      if (!persist()) return;
    }
    await refreshSavedJobs();
    notify('Saved job deleted. Any open working copy remains.');
  } catch (error) { notify(t('Could not delete job: {error}', { error: errorMessage(error) }), true); }
  finally { jobBusy = false; }
});

for (const [id, key] of [['posted-date', 'postedOn'], ['deadline-date', 'deadlineOn'], ['applied-date', 'appliedOn'], ['tracking-status', 'status']]) {
  $(id).addEventListener(id === 'tracking-status' ? 'change' : 'input', () => {
    if (!trackingDraft) return;
    if (key === 'status') trackingDraft.status = $(id).value;
    else dateEdits[key] = $(id).value;
  });
}

$('add-followup').addEventListener('click', () => {
  if (!trackingDraft) return;
  let date;
  try { date = Settings.parseDate($('followup-date').value, state.settings.dateFormat); }
  catch { return notify(t('Invalid date. Use {format}.', { format: Settings.datePatterns[state.settings.dateFormat] }), true); }
  if (!date) return notify('Choose a valid follow-up date.', true);
  if (trackingDraft.followUps.includes(date)) return notify('That follow-up date is already listed.', true);
  if (trackingDraft.followUps.length >= 100) return notify('You can add up to 100 follow-up dates per job.', true);
  trackingDraft.followUps.push(date);
  trackingDraft.followUps.sort();
  $('followup-date').value = '';
  renderTracking();
});

async function submitTracking(tracking, message) {
  if (jobBusy) return notify('Wait for the current job operation to finish.', true);
  if (!state.jobId) return notify('Save or load a job first.', true);
  const id = state.jobId;
  const revision = workspaceRevision;
  jobBusy = true;
  $('tracking-form').disabled = true;
  let saved = false;
  try {
    const updated = await window.desktop.saveTracking(id, tracking);
    saved = true;
    savedJobs = savedJobs.map((job) => job.id === id ? updated : job);
    if (revision === workspaceRevision && state.jobId === id) {
      trackingDraft = structuredClone(updated.tracking);
      trackingJobId = id;
      syncDateEdits();
    }
    renderAnalytics();
    renderCalendar();
    await refreshSavedJobs(id);
    notify(message);
  } catch (error) {
    notify(t(saved ? 'Tracking was saved, but the library could not be refreshed: {error}' : 'Could not save tracking: {error}', { error: errorMessage(error) }), true);
  } finally {
    jobBusy = false;
    renderTracking();
  }
}

$('save-tracking').addEventListener('click', () => {
  if (!trackingDraft) return;
  try { submitTracking(collectTracking(), 'Tracking saved.'); }
  catch (error) { notify(errorMessage(error), true); }
});

$('mark-applied').addEventListener('click', () => {
  if (jobBusy) return notify('Wait for the current job operation to finish.', true);
  if (!trackingDraft) return;
  try {
    const tracking = collectTracking();
    if (!confirm(t('Confirm that you actually submitted an application for this job. Pending tracking dates will also be saved.'))) return;
    submitTracking({ ...tracking, status: 'Applied' }, 'Application confirmed and tracking saved. Add an application date if known.');
  } catch (error) { notify(errorMessage(error), true); }
});

$('undo-applied').addEventListener('click', () => {
  if (jobBusy) return notify('Wait for the current job operation to finish.', true);
  if (!trackingDraft) return;
  try {
    const tracking = collectTracking();
    if (!confirm(t('Remove the application confirmation and application date? Other tracking dates will be saved.'))) return;
    submitTracking({ ...tracking, status: 'Saved', appliedOn: '' }, 'Application confirmation removed.');
  } catch (error) { notify(errorMessage(error), true); }
});

$('calendar-prev').addEventListener('click', () => {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
  renderCalendar();
});
$('calendar-next').addEventListener('click', () => {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
  renderCalendar();
});

$('compare').addEventListener('click', async () => {
  if (busy) return;
  const input = { model: state.model, profile: state.profile, targets: [...state.targets], job: state.job, outputLanguage: aiLanguage() };
  const revision = workspaceRevision;
  setBusy(true);
  clearResults();
  notify('Comparing locally. This may take a few minutes.');
  try {
    const result = await window.desktop.compareTargets(input);
    if (revision !== workspaceRevision || input.profile !== state.profile || input.job !== state.job ||
        input.model !== state.model || input.outputLanguage !== aiLanguage() || JSON.stringify(input.targets) !== JSON.stringify(state.targets)) {
      notify('Inputs changed while comparing. Run the comparison again.', true);
      return;
    }
    renderResults(result);
    notify('Comparison complete. Review the evidence and interpretation.');
  } catch (error) { notify(errorMessage(error), true); }
  finally { setBusy(false); }
});

$('export-resume').addEventListener('click', async () => {
  const draft = currentDraft();
  if (!draft) return;
  try {
    if (await window.desktop.saveFile({ kind: 'resume', content: draft.content })) notify('Resume exported.');
  } catch (error) { notify(t('Export failed: {error}', { error: errorMessage(error) }), true); }
});

$('backup').addEventListener('click', async () => {
  try {
    const content = recoveryRaw ?? JSON.stringify({ ...state, savedJobs: await window.desktop.listJobs() }, null, 2);
    if (await window.desktop.saveFile({ kind: 'backup', content })) notify(recoveryRaw ? 'Raw workspace exported; it does not include saved jobs.' : 'Backup exported. It may contain private information.');
  } catch (error) { notify(t('Backup failed: {error}', { error: errorMessage(error) }), true); }
});

$('import').addEventListener('click', async () => {
  if (busy || jobBusy) return notify('Wait for the current operation to finish before importing.', true);
  if (!confirm(t('Importing replaces your workspace and, if the backup contains saved jobs, your job library. Export a backup first if you want to keep them. Continue?'))) return;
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
    selectedDraft = '';
    recoveryRaw = null;
    workspaceLocked = false;
    success = true;
    render();
    await refreshSavedJobs(state.jobId);
    restoreSavedAnalysis();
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

refreshSavedJobs(state.jobId).then(restoreSavedAnalysis)
  .catch((error) => notify(t('Could not load saved jobs: {error}', { error: errorMessage(error) }), true));
