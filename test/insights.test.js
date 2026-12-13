const test = require('node:test');
const assert = require('node:assert/strict');
const { isCalendarDate, summarize, calendarEvents } = require('../public/insights');

function job(id, tracking, skills = [], count = null) {
  return {
    id, label: id, tracking: { status: 'Saved', postedOn: '', deadlineOn: '', appliedOn: '', followUps: [], ...tracking },
    analysis: { analyzedAt: '2026-03-01T10:00:00Z', result: {
      required_skills: skills.map((value) => ({ value })), applicant_count: count
    } }
  };
}

test('calendar dates reject ambiguity and invalid dates', () => {
  assert.equal(isCalendarDate('2024-02-29'), true);
  assert.equal(isCalendarDate('2026-02-29'), false);
  assert.equal(isCalendarDate('June 1'), false);
  assert.equal(isCalendarDate('2026-13-01'), false);
});

test('analytics count unique skills per job and deadlines within 30 inclusive days', () => {
  const jobs = [
    job('a', { status: 'Applied', deadlineOn: '2026-03-01' }, ['SQL', ' sql ', 'Writing'], { value: '25 applicants', quote: '25 applicants' }),
    job('b', { status: 'Interviewing', deadlineOn: '2026-03-30' }, ['Sql']),
    job('c', { deadlineOn: '2026-03-31' }, ['Writing']),
    job('d', { deadlineOn: '2026-02-28' })
  ];
  const result = summarize(jobs, '2026-03-01');
  assert.equal(result.total, 4);
  assert.deepEqual(result.upcoming.map((item) => item.jobId), ['a', 'b']);
  assert.equal(result.statusCounts.Saved, 2);
  assert.equal(result.statusCounts.Applied, 1);
  assert.equal(result.statusCounts.Interviewing, 1);
  assert.deepEqual(result.skills, [{ label: 'SQL', jobs: 2 }, { label: 'Writing', jobs: 2 }]);
  assert.equal(result.applicantReports.length, 1);
  assert.equal(result.applicantReports[0].value, '25 applicants');
});

test('calendar includes posting, deadline and all follow-ups only in the selected month', () => {
  const jobs = [job('a', { postedOn: '2026-02-28', deadlineOn: '2026-03-01', followUps: ['2026-03-05', '2026-03-20', '2026-04-01'] })];
  assert.deepEqual(calendarEvents(jobs, 2026, 3).map((event) => [event.date, event.type]), [
    ['2026-03-01', 'Deadline'], ['2026-03-05', 'Follow-up'], ['2026-03-20', 'Follow-up']
  ]);
  assert.equal(calendarEvents(jobs, 2026, 2)[0].type, 'Posted');
  assert.equal(calendarEvents(jobs, 2026, 1).length, 0);
});
