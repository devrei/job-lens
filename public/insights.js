'use strict';

const Insights = (() => {
  const statuses = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected', 'Withdrawn'];

  function isCalendarDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    if (year < 1) return false;
    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(year, month - 1, day);
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }

  function localDate(date = new Date()) {
    return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function addDays(value, days) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(0);
    date.setFullYear(year, month - 1, day);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + days);
    return localDate(date);
  }

  function summarize(jobs, today = localDate()) {
    if (!isCalendarDate(today)) throw new Error('Invalid date for analytics.');
    const lastDay = addDays(today, 29);
    const statusCounts = Object.fromEntries(statuses.map((status) => [status, 0]));
    const skillCounts = new Map();
    const applicantReports = [];
    for (const job of jobs) {
      statusCounts[job.tracking.status]++;
      const uniqueSkills = new Map();
      for (const skill of job.analysis?.result.required_skills ?? []) {
        const label = skill.value.trim().replace(/\s+/g, ' ');
        const key = label.toLocaleLowerCase();
        if (key && !uniqueSkills.has(key)) uniqueSkills.set(key, label);
      }
      for (const [key, label] of uniqueSkills) {
        const existing = skillCounts.get(key) || { label, jobs: 0 };
        existing.jobs++;
        skillCounts.set(key, existing);
      }
      const count = job.analysis?.result.applicant_count;
      if (count) applicantReports.push({ jobId: job.id, label: job.label, value: count.value, quote: count.quote, analyzedAt: job.analysis.analyzedAt });
    }
    return {
      total: jobs.length,
      statusCounts,
      upcoming: jobs.filter((job) => job.tracking.deadlineOn >= today && job.tracking.deadlineOn <= lastDay)
        .map((job) => ({ jobId: job.id, label: job.label, date: job.tracking.deadlineOn }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label)),
      skills: [...skillCounts.values()].sort((a, b) => b.jobs - a.jobs || a.label.localeCompare(b.label)),
      applicantReports
    };
  }

  function calendarEvents(jobs, year, month) {
    const prefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-`;
    const events = [];
    for (const job of jobs) {
      const dates = [
        ['Posted', job.tracking.postedOn],
        ['Deadline', job.tracking.deadlineOn],
        ...job.tracking.followUps.map((date) => ['Follow-up', date])
      ];
      for (const [type, date] of dates) {
        if (date && date.startsWith(prefix)) events.push({ date, type, jobId: job.id, label: job.label });
      }
    }
    return events.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || a.type.localeCompare(b.type));
  }

  return { statuses, isCalendarDate, localDate, summarize, calendarEvents };
})();

if (typeof module !== 'undefined') module.exports = Insights;
