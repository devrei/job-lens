'use strict';

function createInsightsView({ $, getJobs, getLanguage, t, formatDate, formatNumber, formatDateTime, makeElement, jobLink }) {
  const currentMonth = new Date();
  let calendarMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);

  function renderAnalytics() {
    const content = $('analytics-content');
    content.replaceChildren();
    const summary = Insights.summarize(getJobs());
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
    const language = getLanguage();
    $('calendar-month').textContent = calendarMonth.toLocaleDateString(language, { month: 'long', year: 'numeric' });
    const grid = $('calendar-grid');
    grid.replaceChildren();
    for (let day = 0; day < 7; day++) grid.append(makeElement('div', new Intl.DateTimeFormat(language, { weekday: 'short' }).format(new Date(2023, 0, day + 1)), 'calendar-weekday'));
    for (let index = 0; index < new Date(year, month, 1).getDay(); index++) grid.append(makeElement('div', ''));
    const events = Insights.calendarEvents(getJobs(), year, month + 1);
    const days = new Date(year, month + 1, 0).getDate();
    for (let day = 1; day <= days; day++) {
      const date = Insights.localDate(new Date(year, month, day));
      const cell = makeElement('div', '', 'calendar-day');
      cell.setAttribute('aria-label', formatDate(date));
      cell.append(makeElement('strong', formatNumber(day)));
      for (const event of events.filter((item) => item.date === date)) {
        const link = jobLink(event.jobId, `${t(event.type)}: ${event.label}`);
        link.className = 'calendar-event';
        link.setAttribute('aria-label', `${formatDate(date)} · ${t(event.type)}: ${event.label}`);
        cell.append(link);
      }
      grid.append(cell);
    }
  }

  $('calendar-prev').addEventListener('click', () => {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
    renderCalendar();
  });
  $('calendar-next').addEventListener('click', () => {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
    renderCalendar();
  });

  return { renderAnalytics, renderCalendar };
}
