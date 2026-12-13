'use strict';

function createComparisonView({ $, getState, getRevision, isBusy, setBusy, aiLanguage, t, notify, makeElement, errorMessage }) {
  let currentComparison = null;

  function clearResults() {
    currentComparison = null;
    $('results').replaceChildren();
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

  $('compare').addEventListener('click', async () => {
    if (isBusy()) return;
    const state = getState();
    const input = { model: state.model, profile: state.profile, targets: [...state.targets], job: state.job, outputLanguage: aiLanguage() };
    const revision = getRevision();
    setBusy(true);
    clearResults();
    notify('Comparing locally. This may take a few minutes.');
    try {
      const result = await window.desktop.compareTargets(input);
      const current = getState();
      if (revision !== getRevision() || input.profile !== current.profile || input.job !== current.job ||
          input.model !== current.model || input.outputLanguage !== aiLanguage() || JSON.stringify(input.targets) !== JSON.stringify(current.targets)) {
        notify('Inputs changed while comparing. Run the comparison again.', true);
        return;
      }
      renderResults(result);
      notify('Comparison complete. Review the evidence and interpretation.');
    } catch (error) { notify(errorMessage(error), true); }
    finally { setBusy(false); }
  });

  return {
    clearResults,
    rerender: () => { if (currentComparison) renderResults(currentComparison); }
  };
}
