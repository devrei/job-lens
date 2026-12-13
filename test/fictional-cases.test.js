const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../data/fictional-cases.json');

test('fictional scenarios link five profiles to twenty distinct jobs with reviewable expectations', () => {
  assert.equal(data.profiles.length, 5);
  assert.equal(data.jobs.length, 20);
  assert.equal(data.cases.length, 20);
  for (const collection of [data.profiles, data.jobs, data.cases]) {
    assert.equal(new Set(collection.map((item) => item.id)).size, collection.length);
  }
  assert.equal(new Set(data.cases.map((item) => item.job_id)).size, 20);
  for (const scenario of data.cases) {
    const profile = data.profiles.find((item) => item.id === scenario.profile_id);
    const job = data.jobs.find((item) => item.id === scenario.job_id);
    assert.ok(profile && profile.profile && profile.targets.length >= 2);
    assert.ok(job && job.text && job.title);
    assert.ok(scenario.rationale);
    assert.ok(scenario.preferred_target === null || profile.targets.includes(scenario.preferred_target));
  }
  for (const profile of data.profiles) {
    const cases = data.cases.filter((item) => item.profile_id === profile.id);
    assert.equal(cases.length, 4);
    assert.ok(cases.some((item) => item.preferred_target === null));
    for (const target of profile.targets) assert.ok(cases.some((item) => item.preferred_target === target));
  }
});
