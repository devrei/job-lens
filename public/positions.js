'use strict';

function createPositionsView({ $, getState, getRevision, isBusy, isLocked, setBusy, aiLanguage, t, notify, persist, selectOptions, formatNumber, makeElement, errorMessage, clearResults }) {
  let suggestions = [];

  function renderTargets() {
    const state = getState();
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
        const hadFocus = document.activeElement === remove;
        const index = [...$('target-list').querySelectorAll('button')].indexOf(remove);
        const current = getState();
        current.targets = current.targets.filter((item) => item !== target);
        persist();
        clearResults();
        renderTargets();
        if (hadFocus) {
          const buttons = $('target-list').querySelectorAll('button');
          (buttons[Math.min(index, buttons.length - 1)] || $('target-input')).focus();
        }
      });
      row.append(title, remove);
      $('target-list').append(row);
    }
    selectOptions($('draft-target'), state.targets.map((item) => [item, item]), $('draft-target').value, 'Add a target position first');
    renderSuggestions();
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
      const targets = getState().targets;
      const exists = targets.some((target) => target.toLocaleLowerCase() === suggestion.title.toLocaleLowerCase());
      add.textContent = t(exists ? 'Added' : 'Add position');
      add.disabled = exists || targets.length >= 12 || isLocked();
      add.setAttribute('aria-label', t('Add {name}', { name: suggestion.title }));
      add.addEventListener('click', () => {
        const hadFocus = document.activeElement === add;
        const index = [...container.querySelectorAll('button')].indexOf(add);
        const currentTargets = getState().targets;
        if (currentTargets.length >= 12 || currentTargets.some((target) => target.toLocaleLowerCase() === suggestion.title.toLocaleLowerCase())) return;
        currentTargets.push(suggestion.title);
        const saved = persist();
        clearResults();
        renderTargets();
        if (hadFocus) {
          const buttons = [...container.querySelectorAll('button')];
          (buttons.slice(index + 1).find((button) => !button.disabled) ||
            buttons.slice(0, index).reverse().find((button) => !button.disabled) ||
            $('suggest-targets')).focus();
        }
        if (saved) notify('Target position added.');
      });
      row.append(info, add);
      container.append(row);
    }
  }

  $('target-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const target = $('target-input').value.trim();
    if (!target) return notify('Enter a target position.', true);
    const targets = getState().targets;
    if (targets.length >= 12) return notify('You can add up to 12 target positions.', true);
    if (targets.some((item) => item.toLocaleLowerCase() === target.toLocaleLowerCase())) return notify('That target position already exists.', true);
    targets.push(target);
    $('target-input').value = '';
    const saved = persist();
    clearResults();
    renderTargets();
    if (saved) notify('Target position added.');
  });

  $('suggest-targets').addEventListener('click', async () => {
    if (isBusy()) return;
    const state = getState();
    const input = { model: state.model, profile: state.profile, outputLanguage: aiLanguage() };
    const revision = getRevision();
    setBusy(true);
    clearSuggestions();
    notify('Finding possible positions locally. This may take a few minutes.');
    try {
      const result = await window.desktop.suggestTargets(input);
      const current = getState();
      if (revision !== getRevision() || input.profile !== current.profile || input.model !== current.model || input.outputLanguage !== aiLanguage()) {
        notify('Profile or model changed while generating suggestions. Try again.', true);
        return;
      }
      suggestions = result;
      renderSuggestions();
      notify(result.length ? 'Review the suggestions and add any positions you want to pursue.' : 'The model could not suggest positions from this profile. Add more detail or enter positions manually.');
    } catch (error) { notify(errorMessage(error), true); }
    finally { setBusy(false); }
  });

  return { renderTargets, clearSuggestions };
}
