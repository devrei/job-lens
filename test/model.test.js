const test = require('node:test');
const assert = require('node:assert/strict');
const { generateDraft, compareTargets, suggestTargets, analyzeJob, listModels } = require('../model');

const profile = 'Software engineer at Acme. Built React dashboards.';
const job = 'Build React dashboards. Experience managing teams preferred.';
const targets = ['Software Engineer', 'Engineering Manager'];
const valid = {
  recommended_target: 'Software Engineer',
  recommendation_reason: 'The profile and posting both describe React dashboards.',
  assessments: [
    { target: 'Software Engineer', match: 'strong', confidence: 'medium', summary: 'Relevant work.',
      evidence: [{ job_quote: 'React dashboards', profile_quote: 'React dashboards' }],
      gaps: [{ job_quote: 'Experience managing teams', note: 'Not demonstrated.' }] },
    { target: 'Engineering Manager', match: 'unclear', confidence: 'low', summary: 'Not enough evidence.',
      evidence: [], gaps: [] }
  ]
};

function fakeModel(result, inspect = () => {}) {
  return async (url, options) => {
    inspect(url, JSON.parse(options.body));
    return { ok: true, json: async () => ({ response: JSON.stringify(result) }) };
  };
}

test('draft sends profile to local Ollama and returns editable markdown', async () => {
  const result = await generateDraft({ model: 'example', profile, target: targets[0] },
    fakeModel({ markdown: '# Resume\nBuilt React dashboards.' }, (url, request) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/generate');
      assert.equal(request.model, 'example');
      assert.deepEqual(JSON.parse(request.prompt), { profile, target: targets[0] });
    }));
  assert.match(result, /^# Resume/);
});

test('AI output language is optional and cannot change source-quote instructions', async () => {
  const input = { model: 'example', profile, target: targets[0] };
  await generateDraft({ ...input, outputLanguage: 'es-MX' }, fakeModel({ markdown: '# Currículum' }, (_url, request) => {
    assert.match(request.system, /Mexican Spanish/);
    assert.match(request.system, /Never translate JSON keys, enum values, exact source quotes/);
  }));
  await generateDraft(input, fakeModel({ markdown: '# Resume' }, (_url, request) => {
    assert.doesNotMatch(request.system, /Write generated natural-language content in/);
  }));
  await assert.rejects(generateDraft({ ...input, outputLanguage: 'invalid' }, fakeModel({ markdown: '# Resume' })), /Invalid AI response language/);
});

test('position suggestions use the profile and require supporting quotes', async () => {
  const suggestions = [{ title: ' Frontend Engineer ', reason: 'Dashboard experience.', profile_quote: 'React dashboards' }];
  const result = await suggestTargets({ model: 'example', profile },
    fakeModel({ suggestions }, (_url, request) => {
      assert.deepEqual(JSON.parse(request.prompt), { profile });
    }));
  assert.deepEqual(result, [{ ...suggestions[0], title: 'Frontend Engineer' }]);
  assert.deepEqual(await suggestTargets({ model: 'example', profile }, fakeModel({ suggestions: [] })), []);
  await assert.rejects(suggestTargets({ model: 'example', profile }, fakeModel({
    suggestions: [{ ...suggestions[0], profile_quote: 'Led a team' }]
  })), /not found/);
  await assert.rejects(suggestTargets({ model: 'example', profile }, fakeModel({
    suggestions: [suggestions[0], { ...suggestions[0], title: 'frontend engineer' }]
  })), /duplicate/);
  await assert.rejects(suggestTargets({ model: 'example', profile: '' }, fakeModel({ suggestions })), /Career profile/);
});

test('job extraction preserves source quotes, dates, and explicitly stated applicants', async () => {
  const posting = 'Company: Fictional Co. Builds bicycles. Posted: June 1. Deadline: July 1. 25 applicants. Requires welding. Prefers retail experience.';
  const analysis = {
    company: { value: 'Fictional Co', quote: 'Fictional Co' },
    company_about: { value: 'Builds bicycles', quote: 'Builds bicycles' },
    posted_date: { value: 'June 1', quote: 'Posted: June 1' },
    deadline: { value: 'July 1', quote: 'Deadline: July 1' },
    applicant_count: { value: '25 applicants', quote: '25 applicants' },
    required_experience: [], preferred_experience: [{ value: 'Retail experience', quote: 'Prefers retail experience' }],
    required_skills: [{ value: 'Welding', quote: 'Requires welding' }], preferred_skills: []
  };
  assert.deepEqual(await analyzeJob({ model: 'example', job: posting, outputLanguage: 'ja-JP' }, fakeModel(analysis, (_url, request) => {
    assert.deepEqual(JSON.parse(request.prompt), { job: posting });
    assert.match(request.system, /Japanese/);
    assert.match(request.system, /exact source quotes/);
  })), analysis);
  const inventedDate = { ...analysis, posted_date: { value: 'June 2', quote: 'Posted: June 1' } };
  await assert.rejects(analyzeJob({ model: 'example', job: posting }, fakeModel(inventedDate)), /not quoted verbatim/);
  const clicked = { ...analysis, applicant_count: { value: '25', quote: '25 people clicked apply' } };
  await assert.rejects(analyzeJob({ model: 'example', job: `${posting} 25 people clicked apply` }, fakeModel(clicked)), /cannot be a click count/);
  const spanishCount = { ...analysis, applicant_count: { value: '25 postulantes', quote: '25 postulantes' } };
  assert.deepEqual((await analyzeJob({ model: 'example', job: `${posting} 25 postulantes` }, fakeModel(spanishCount))).applicant_count, spanishCount.applicant_count);
  const spanishClicks = { ...analysis, applicant_count: { value: '25 postulantes', quote: '25 postulantes hicieron clic' } };
  await assert.rejects(analyzeJob({ model: 'example', job: `${posting} 25 postulantes hicieron clic` }, fakeModel(spanishClicks)), /cannot be a click count/);
  await assert.rejects(analyzeJob({ model: 'example', job: posting }, fakeModel({ ...analysis, company: { value: 'Unknown', quote: 'Missing' } })), /not found/);
});

test('comparison accepts grounded quotes for all targets', async () => {
  const result = await compareTargets({ model: 'example', profile, job, targets }, fakeModel(valid));
  assert.deepEqual(result, valid);
  const noRecommendation = { ...valid, recommended_target: null, recommendation_reason: 'Not enough information.' };
  assert.deepEqual(await compareTargets({ model: 'example', profile, job, targets }, fakeModel(noRecommendation)), noRecommendation);
});

test('comparison rejects invented quotes and missing targets', async () => {
  const invented = structuredClone(valid);
  invented.assessments[0].evidence[0].profile_quote = 'Managed a team';
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets }, fakeModel(invented)), /not found/);
  const missing = { assessments: [valid.assessments[0]] };
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets }, fakeModel(missing)), /each target/);
  const invalidRecommendation = { ...valid, recommended_target: 'Designer' };
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets }, fakeModel(invalidRecommendation)), /invalid recommendation/);
});

test('model picker lists distinct installed models from local Ollama', async () => {
  const models = await listModels(async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/tags');
    assert.equal(options.body, undefined);
    return { ok: true, json: async () => ({ models: [{ name: 'z:latest' }, { name: 'a:latest' }, { name: 'z:latest' }] }) };
  });
  assert.deepEqual(models, ['a:latest', 'z:latest']);
  assert.deepEqual(await listModels(async () => ({ ok: true, json: async () => ({ models: [] }) })), []);
  await assert.rejects(listModels(async () => ({ ok: true, json: async () => ({ models: [{}] }) })), /invalid model list/);
  await assert.rejects(listModels(async () => { throw new Error('offline'); }), /Could not reach local Ollama/);
});

test('invalid input, model output and Ollama failures are surfaced', async () => {
  await assert.rejects(generateDraft({ model: 'example', profile: '', target: targets[0] }), /Career profile/);
  await assert.rejects(generateDraft({ model: 'example', profile, target: targets[0] }, fakeModel({ markdown: '' })), /invalid resume/);
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets: [] }), /1 and 12/);
  await assert.rejects(generateDraft({ model: 'example', profile, target: targets[0] },
    async () => ({ ok: false, status: 404, text: async () => 'model not found' })), /model not found/);
});
