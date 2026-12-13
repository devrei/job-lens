'use strict';

function createJobsView({ $, getState, getRevision, advanceRevision, isBusy, isLocked, setBusy, aiLanguage,
  getTracking, refreshInsights, t, notify, persist, selectOptions, formatDateTime, makeElement, errorMessage, clearResults, restoreFocusIfLost }) {
  let savedJobs = [];
  let jobAnalysis = null;
  let jobBusy = false;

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

  function renderSelect(selected = $('saved-job-select').value || getState().jobId) {
    selectOptions($('saved-job-select'), savedJobs.map((job) => [job.id, job.label]), selected, 'No saved jobs');
  }

  async function refreshSavedJobs(selected = $('saved-job-select').value || getState().jobId) {
    savedJobs = await window.desktop.listJobs();
    renderSelect(selected);
    refreshInsights();
  }

  function restoreSavedAnalysis() {
    const state = getState();
    const job = savedJobs.find((item) => item.id === state.jobId);
    jobAnalysis = job && job.text === state.job ? job.analysis : null;
    renderJobAnalysis();
    getTracking().load(job);
    getTracking().renderTracking();
  }

  function clearAnalysis() {
    jobAnalysis = null;
    renderJobAnalysis();
  }

  function openWorkingJob(job) {
    const state = getState();
    if (state.job && !confirm(t('Replace the current working job? Changes not saved to the library or tracking will be lost.'))) return false;
    state.job = job.text;
    state.jobLabel = job.label;
    state.jobUrl = job.url;
    state.jobId = job.id;
    advanceRevision();
    $('job').value = state.job;
    $('job-label').value = state.jobLabel;
    $('job-url').value = state.jobUrl;
    jobAnalysis = job.analysis;
    getTracking().load(job);
    $('followup-date').value = '';
    renderJobAnalysis();
    getTracking().renderTracking();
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

  $('analyze-job').addEventListener('click', async () => {
    if (isBusy()) return;
    const state = getState();
    const input = { model: state.model, job: state.job, outputLanguage: aiLanguage() };
    const revision = getRevision();
    setBusy(true);
    notify('Extracting job details locally. This may take a few minutes.');
    try {
      const result = await window.desktop.analyzeJob(input);
      const current = getState();
      if (revision !== getRevision() || input.job !== current.job || input.model !== current.model || input.outputLanguage !== aiLanguage()) {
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
    const state = getState();
    if (!state.jobLabel.trim() || !state.job.trim()) return notify('Enter a job name and paste the job posting before saving.', true);
    jobBusy = true;
    const input = { id: state.jobId || null, label: state.jobLabel.trim(), url: state.jobUrl.trim(), text: state.job, analysis: jobAnalysis };
    const revision = getRevision();
    const focused = document.activeElement === $('save-job') ? $('save-job') : null;
    $('save-job').disabled = true;
    let savedToLibrary = false;
    try {
      const saved = await window.desktop.saveJob(input);
      savedToLibrary = true;
      if (revision !== getRevision()) {
        await refreshSavedJobs(saved.id);
        notify('Job saved in the library. Your working job changed during the save.');
        return;
      }
      const current = getState();
      current.jobId = saved.id;
      const changed = input.text !== current.job || input.label !== current.jobLabel.trim() ||
        input.url !== current.jobUrl.trim() || input.analysis !== jobAnalysis;
      const workspaceSaved = persist();
      await refreshSavedJobs(saved.id);
      getTracking().renderTracking();
      if (workspaceSaved) notify(changed ? 'Job saved, but newer edits are not yet saved to the library.' : 'Job saved locally. Save again after further changes.');
    } catch (error) { notify(t(savedToLibrary ? 'Job was saved, but the library could not be refreshed: {error}' : 'Could not save job: {error}', { error: errorMessage(error) }), true); }
    finally { jobBusy = false; $('save-job').disabled = isLocked(); getTracking().renderTracking(); restoreFocusIfLost(focused); }
  });

  $('load-job').addEventListener('click', () => {
    const job = savedJobs.find((item) => item.id === $('saved-job-select').value);
    if (!job) return notify('Choose a saved job first.', true);
    openWorkingJob(job);
  });

  $('new-job').addEventListener('click', () => {
    const state = getState();
    if (state.job && !confirm(t('Clear the current working job? Changes not saved to the library or tracking will be lost.'))) return;
    state.job = '';
    state.jobLabel = '';
    state.jobUrl = '';
    state.jobId = '';
    advanceRevision();
    $('job').value = '';
    $('job-label').value = '';
    $('job-url').value = '';
    getTracking().reset();
    clearAnalysis();
    getTracking().renderTracking();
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
      if (getState().jobId === job.id) {
        getState().jobId = '';
        getTracking().reset();
        getTracking().renderTracking();
        if (!persist()) return;
      }
      await refreshSavedJobs();
      notify('Saved job deleted. Any open working copy remains.');
    } catch (error) { notify(t('Could not delete job: {error}', { error: errorMessage(error) }), true); }
    finally { jobBusy = false; }
  });

  return {
    getJobs: () => savedJobs, setJobs: (jobs) => { savedJobs = jobs; },
    isJobBusy: () => jobBusy, setJobBusy: (value) => { jobBusy = value; },
    renderJobAnalysis, clearAnalysis, renderSelect, refreshSavedJobs, restoreSavedAnalysis, jobLink
  };
}
