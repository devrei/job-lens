'use strict';

function createResumeView({ $, getState, getRevision, isBusy, setBusy, aiLanguage, t, notify, persist, selectOptions, errorMessage }) {
  let selectedDraft = '';

  function currentDraft() {
    return getState().drafts.find((draft) => draft.id === selectedDraft);
  }

  function renderDrafts() {
    selectOptions($('draft-select'), getState().drafts.map((draft) => [draft.id, `${draft.name || t('Untitled')} · ${draft.target}`]), selectedDraft, 'No saved drafts');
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

  function createDraft(target, content) {
    const state = getState();
    if (state.drafts.length >= 500) throw new Error('The workspace has reached the 500-draft limit.');
    const draft = { id: crypto.randomUUID(), name: `${target} ${t('draft')}`, target, content };
    state.drafts.unshift(draft);
    selectedDraft = draft.id;
    const saved = persist();
    renderDrafts();
    return saved;
  }

  $('blank-draft').addEventListener('click', () => {
    const target = $('draft-target').value;
    if (!target) return notify('Add a target position first.', true);
    try {
      if (createDraft(target, '')) notify('Blank draft created.');
    } catch (error) { notify(errorMessage(error), true); }
  });

  $('generate').addEventListener('click', async () => {
    if (isBusy()) return;
    const state = getState();
    const input = { model: state.model, profile: state.profile, target: $('draft-target').value, outputLanguage: aiLanguage() };
    const revision = getRevision();
    setBusy(true);
    notify('Generating locally. This may take a few minutes.');
    try {
      const content = await window.desktop.generateDraft(input);
      const current = getState();
      if (revision !== getRevision() || input.profile !== current.profile ||
          input.model !== current.model || input.outputLanguage !== aiLanguage() || !current.targets.includes(input.target)) {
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
    const hadFocus = document.activeElement === $('delete-draft');
    const state = getState();
    state.drafts = state.drafts.filter((item) => item.id !== draft.id);
    selectedDraft = '';
    const saved = persist();
    renderDrafts();
    if (hadFocus && $('delete-draft').disabled) $('draft-select').focus();
    if (saved) notify('Draft deleted.');
  });

  $('export-resume').addEventListener('click', async () => {
    const draft = currentDraft();
    if (!draft) return;
    try {
      if (await window.desktop.saveFile({ kind: 'resume', content: draft.content })) notify('Resume exported.');
    } catch (error) { notify(t('Export failed: {error}', { error: errorMessage(error) }), true); }
  });

  return { currentDraft, renderDrafts, resetSelection: () => { selectedDraft = ''; } };
}
