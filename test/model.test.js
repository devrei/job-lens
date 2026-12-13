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
    return Response.json({ response: JSON.stringify(result) });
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
    return Response.json({ models: [{ name: 'z:latest' }, { name: 'a:latest' }, { name: 'z:latest' }] });
  });
  assert.deepEqual(models, ['a:latest', 'z:latest']);
  assert.deepEqual(await listModels(async () => Response.json({ models: [] })), []);
  await assert.rejects(listModels(async () => Response.json({ models: [{}] })), /invalid model list/);
  await assert.rejects(listModels(async () => Response.json({ models: Array(1001).fill({ name: 'example' }) })), /invalid model list/);
  await assert.rejects(listModels(async () => { throw new Error('offline'); }), /Could not reach local Ollama/);
});

test('invalid input, model output and Ollama failures are surfaced', async () => {
  await assert.rejects(generateDraft({ model: 'example', profile: '', target: targets[0] }), /Career profile/);
  await assert.rejects(generateDraft({ model: 'example', profile, target: targets[0] }, fakeModel({ markdown: '' })), /invalid resume/);
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets: [] }), /1 and 12/);
  await assert.rejects(generateDraft({ model: 'example', profile, target: targets[0] },
    async () => new Response('model not found', { status: 404 })), /model not found/);
});

test('model requests enforce input and comparison output limits', async () => {
  const neverFetch = async () => { throw new Error('Unexpected request'); };
  await assert.rejects(generateDraft({ model: 'example', profile: 'x'.repeat(50001), target: targets[0] }, neverFetch), /50000 characters/);
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets: Array(13).fill('Role') }, neverFetch), /1 and 12/);
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets: ['Role', 'role'] }, neverFetch), /distinct/);
  const atLimit = structuredClone(valid);
  atLimit.assessments[0].summary = 'x'.repeat(4000);
  assert.deepEqual(await compareTargets({ model: 'example', profile, job, targets }, fakeModel(atLimit)), atLimit);
  const tooLong = structuredClone(atLimit);
  tooLong.assessments[0].summary += 'x';
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets }, fakeModel(tooLong)), /invalid assessment/);
  const tooMany = structuredClone(valid);
  tooMany.assessments[0].evidence = Array(41).fill(valid.assessments[0].evidence[0]);
  await assert.rejects(compareTargets({ model: 'example', profile, job, targets }, fakeModel(tooMany)), /invalid assessment/);
});

test('comparison accepts boundary-sized citations and rejects oversized fields', async () => {
  const profileText = 'p'.repeat(2001);
  const jobText = 'j'.repeat(2001);
  const evidence = { job_quote: jobText.slice(0, 2000), profile_quote: profileText.slice(0, 2000) };
  const gap = { job_quote: jobText.slice(0, 2000), note: 'n'.repeat(4000) };
  const boundary = {
    recommended_target: 'Role', recommendation_reason: 'r'.repeat(4000),
    assessments: [{ target: 'Role', match: 'mixed', confidence: 'medium', summary: 's'.repeat(4000),
      evidence: Array(40).fill(evidence), gaps: Array(40).fill(gap) }]
  };
  const input = { model: 'example', profile: profileText, job: jobText, targets: ['Role'] };
  assert.deepEqual(await compareTargets(input, fakeModel(boundary)), boundary);
  const changes = [
    [(result) => { result.recommendation_reason += 'r'; }, /invalid recommendation/],
    [(result) => { result.assessments[0].evidence.push(evidence); }, /invalid assessment/],
    [(result) => { result.assessments[0].gaps.push(gap); }, /invalid assessment/],
    [(result) => { result.assessments[0].evidence[0].job_quote = jobText; }, /not found/],
    [(result) => { result.assessments[0].evidence[0].profile_quote = profileText; }, /not found/],
    [(result) => { result.assessments[0].gaps[0].job_quote = jobText; }, /without a valid/],
    [(result) => { result.assessments[0].gaps[0].note += 'n'; }, /without a valid/]
  ];
  for (const [change, message] of changes) {
    const oversized = structuredClone(boundary);
    change(oversized);
    await assert.rejects(compareTargets(input, fakeModel(oversized)), message);
  }
});

test('Ollama responses are capped by bytes while reading the stream', async () => {
  const prefix = '{"models":[],"padding":"';
  const suffix = '"}';
  const atLimit = prefix + 'x'.repeat(2_000_000 - prefix.length - suffix.length) + suffix;
  assert.deepEqual(await listModels(async () => new Response(atLimit)), []);
  let canceled = false;
  let chunks = 0;
  const stream = new ReadableStream({
    pull(controller) {
      chunks++;
      controller.enqueue(new Uint8Array(chunks === 1 ? 2_000_000 : 1));
    },
    cancel() { canceled = true; }
  });
  await assert.rejects(listModels(async () => new Response(stream)), /2 MB limit/);
  assert.equal(canceled, true);
  await assert.rejects(listModels(async () => new Response('not json')), /invalid JSON/);
});
