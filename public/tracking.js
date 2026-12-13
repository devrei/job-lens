'use strict';

function createTrackingView({ $, getState, getRevision, isLocked, isJobBusy, setJobBusy, getJobs, setJobs,
  refreshSavedJobs, renderAnalytics, renderCalendar, t, notify, formatDate, makeElement, errorMessage, restoreFocusIfLost }) {
  let trackingDraft = null;
  let trackingJobId = '';
  let dateEdits = { appliedOn: '', postedOn: '', deadlineOn: '' };

  function syncDateEdits() {
    for (const key of ['appliedOn', 'postedOn', 'deadlineOn']) {
      dateEdits[key] = trackingDraft ? formatDate(trackingDraft[key]) : '';
    }
  }

  function collectTracking() {
    const result = structuredClone(trackingDraft);
    try {
      for (const key of ['appliedOn', 'postedOn', 'deadlineOn']) result[key] = Settings.parseDate(dateEdits[key], getState().settings.dateFormat);
    } catch {
      throw new Error(t('Invalid date. Use {format}.', { format: Settings.datePatterns[getState().settings.dateFormat] }));
    }
    return result;
  }

  function convertDateFormat(previous, next) {
    if (!trackingDraft) return;
    const dates = Object.fromEntries(Object.entries(dateEdits).map(([field, value]) => [field, Settings.parseDate(value, previous)]));
    const followup = Settings.parseDate($('followup-date').value, previous);
    for (const [field, value] of Object.entries(dates)) dateEdits[field] = Settings.formatDate(value, next);
    $('followup-date').value = Settings.formatDate(followup, next);
  }

  function reset() {
    trackingDraft = null;
    trackingJobId = '';
  }

  function load(job) {
    trackingDraft = job ? structuredClone(job.tracking) : null;
    trackingJobId = job?.id || '';
    syncDateEdits();
  }

  function renderTracking() {
    const job = getJobs().find((item) => item.id === getState().jobId);
    const form = $('tracking-form');
    form.disabled = isLocked() || !job || isJobBusy();
    $('tracking-job-name').textContent = job ? t('Tracking: {name}', { name: job.label }) : t('Save or load a job to track it.');
    if (!job) return;
    if (trackingJobId !== job.id || !trackingDraft) load(job);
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
        const hadFocus = document.activeElement === remove;
        const index = [...$('followup-list').querySelectorAll('button')].indexOf(remove);
        trackingDraft.followUps = trackingDraft.followUps.filter((item) => item !== date);
        renderTracking();
        if (hadFocus) {
          const buttons = $('followup-list').querySelectorAll('button');
          (buttons[Math.min(index, buttons.length - 1)] || $('followup-date')).focus();
        }
      });
      row.append(makeElement('span', formatDate(date)), remove);
      $('followup-list').append(row);
    }
  }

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
    try { date = Settings.parseDate($('followup-date').value, getState().settings.dateFormat); }
    catch { return notify(t('Invalid date. Use {format}.', { format: Settings.datePatterns[getState().settings.dateFormat] }), true); }
    if (!date) return notify('Choose a valid follow-up date.', true);
    if (trackingDraft.followUps.includes(date)) return notify('That follow-up date is already listed.', true);
    if (trackingDraft.followUps.length >= 100) return notify('You can add up to 100 follow-up dates per job.', true);
    trackingDraft.followUps.push(date);
    trackingDraft.followUps.sort();
    $('followup-date').value = '';
    renderTracking();
  });

  async function submitTracking(tracking, message) {
    if (isJobBusy()) return notify('Wait for the current job operation to finish.', true);
    if (!getState().jobId) return notify('Save or load a job first.', true);
    const id = getState().jobId;
    const revision = getRevision();
    const focused = $('tracking-form').contains(document.activeElement) ? document.activeElement : null;
    setJobBusy(true);
    $('tracking-form').disabled = true;
    let saved = false;
    try {
      const updated = await window.desktop.saveTracking(id, tracking);
      saved = true;
      setJobs(getJobs().map((job) => job.id === id ? updated : job));
      if (revision === getRevision() && getState().jobId === id) load(updated);
      renderAnalytics();
      renderCalendar();
      await refreshSavedJobs(id);
      notify(message);
    } catch (error) {
      notify(t(saved ? 'Tracking was saved, but the library could not be refreshed: {error}' : 'Could not save tracking: {error}', { error: errorMessage(error) }), true);
    } finally {
      setJobBusy(false);
      renderTracking();
      if (focused) {
        const destination = focused.hidden ? (focused.id === 'mark-applied' ? $('undo-applied') : $('mark-applied')) : focused;
        restoreFocusIfLost(destination, focused);
      }
    }
  }

  $('save-tracking').addEventListener('click', () => {
    if (!trackingDraft) return;
    try { submitTracking(collectTracking(), 'Tracking saved.'); }
    catch (error) { notify(errorMessage(error), true); }
  });

  $('mark-applied').addEventListener('click', () => {
    if (isJobBusy()) return notify('Wait for the current job operation to finish.', true);
    if (!trackingDraft) return;
    try {
      const tracking = collectTracking();
      if (!confirm(t('Confirm that you actually submitted an application for this job. Pending tracking dates will also be saved.'))) return;
      submitTracking({ ...tracking, status: 'Applied' }, 'Application confirmed and tracking saved. Add an application date if known.');
    } catch (error) { notify(errorMessage(error), true); }
  });

  $('undo-applied').addEventListener('click', () => {
    if (isJobBusy()) return notify('Wait for the current job operation to finish.', true);
    if (!trackingDraft) return;
    try {
      const tracking = collectTracking();
      if (!confirm(t('Remove the application confirmation and application date? Other tracking dates will be saved.'))) return;
      submitTracking({ ...tracking, status: 'Saved', appliedOn: '' }, 'Application confirmation removed.');
    } catch (error) { notify(errorMessage(error), true); }
  });

  return { renderTracking, convertDateFormat, reset, load };
}
