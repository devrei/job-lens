const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const { validateJobAnalysis } = require('./model');
const { statuses, isCalendarDate } = require('./public/insights');

function defaultTracking() {
  return { status: 'Saved', appliedOn: '', postedOn: '', deadlineOn: '', followUps: [] };
}

function validateTracking(tracking) {
  if (!tracking || typeof tracking !== 'object' || !statuses.includes(tracking.status) ||
      !['appliedOn', 'postedOn', 'deadlineOn'].every((key) => tracking[key] === '' || isCalendarDate(tracking[key])) ||
      !Array.isArray(tracking.followUps) || tracking.followUps.length > 100 ||
      !tracking.followUps.every(isCalendarDate) || new Set(tracking.followUps).size !== tracking.followUps.length ||
      (tracking.status === 'Saved' && tracking.appliedOn !== '')) {
    throw new Error('Invalid application tracking information.');
  }
  return { status: tracking.status, appliedOn: tracking.appliedOn, postedOn: tracking.postedOn,
    deadlineOn: tracking.deadlineOn, followUps: [...tracking.followUps].sort() };
}

function validateJob(job) {
  if (!job || typeof job !== 'object' ||
      typeof job.id !== 'string' || !job.id.trim() || job.id.length > 100 ||
      typeof job.label !== 'string' || !job.label.trim() || job.label.length > 200 ||
      typeof job.text !== 'string' || !job.text.trim() || job.text.length > 50000 ||
      typeof job.url !== 'string' || job.url.length > 2048 ||
      typeof job.createdAt !== 'string' || !Number.isFinite(Date.parse(job.createdAt)) ||
      typeof job.updatedAt !== 'string' || !Number.isFinite(Date.parse(job.updatedAt))) {
    throw new Error('Invalid saved job data.');
  }
  if (job.url) {
    let url;
    try { url = new URL(job.url); } catch { throw new Error('Enter a valid HTTP or HTTPS job URL.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('Enter a valid HTTP or HTTPS job URL without credentials.');
    }
  }
  if (job.analysis !== null) {
    if (!job.analysis || typeof job.analysis !== 'object' ||
        typeof job.analysis.analyzedAt !== 'string' || !Number.isFinite(Date.parse(job.analysis.analyzedAt))) {
      throw new Error('Invalid job analysis timestamp.');
    }
    validateJobAnalysis(job.analysis.result, job.text);
  }
  return { ...job, tracking: validateTracking(job.tracking === undefined ? defaultTracking() : job.tracking) };
}

function createJobsStore(filename) {
  const db = new DatabaseSync(filename);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 1) {
    db.close();
    throw new Error('The saved jobs database was created by a newer version of this app.');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    PRAGMA user_version = 1;`);
  const readAll = db.prepare('SELECT data FROM jobs');
  const readOne = db.prepare('SELECT data FROM jobs WHERE id = ?');
  const write = db.prepare('INSERT INTO jobs (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
  const remove = db.prepare('DELETE FROM jobs WHERE id = ?');

  function list() {
    return readAll.all().map((row) => validateJob(JSON.parse(row.data)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  function save(input) {
    if (!input || typeof input !== 'object') throw new Error('Invalid saved job data.');
    const now = new Date().toISOString();
    const existing = input.id ? readOne.get(input.id) : null;
    if (input.id && !existing) throw new Error('This saved job no longer exists. Save it as a new job.');
    const old = existing ? validateJob(JSON.parse(existing.data)) : null;
    const job = validateJob({
      id: old?.id || randomUUID(), label: input.label, text: input.text, url: input.url,
      analysis: input.analysis, createdAt: old?.createdAt || now, updatedAt: now,
      tracking: old?.tracking || defaultTracking()
    });
    write.run(job.id, JSON.stringify(job));
    return job;
  }
  function replace(jobs) {
    if (!Array.isArray(jobs) || jobs.length > 5000) throw new Error('Invalid saved jobs backup.');
    const ids = new Set();
    const validated = jobs.map(validateJob);
    for (const job of validated) {
      if (ids.has(job.id)) throw new Error('Saved jobs backup contains duplicate IDs.');
      ids.add(job.id);
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM jobs');
      for (const job of validated) write.run(job.id, JSON.stringify(job));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {
    list, save, replace,
    updateTracking: (id, tracking) => {
      if (typeof id !== 'string' || !id || id.length > 100) throw new Error('Invalid job ID.');
      const row = readOne.get(id);
      if (!row) throw new Error('This saved job no longer exists.');
      const job = validateJob({ ...JSON.parse(row.data), tracking, updatedAt: new Date().toISOString() });
      write.run(job.id, JSON.stringify(job));
      return job;
    },
    delete: (id) => {
      if (typeof id !== 'string' || !id || id.length > 100) throw new Error('Invalid job ID.');
      if (!remove.run(id).changes) throw new Error('This saved job no longer exists.');
    },
    close: () => db.close()
  };
}

module.exports = { createJobsStore };
