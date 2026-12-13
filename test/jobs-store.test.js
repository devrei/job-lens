const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobsStore } = require('../jobs-store');

test('SQLite stores, updates, deletes and safely restores saved postings', () => {
  const store = createJobsStore(':memory:');
  try {
    const first = store.save({ id: null, label: 'Welder', text: 'Requires welding.', url: 'https://example.com/job', analysis: null });
    const second = store.save({ id: null, label: 'Clerk', text: 'Requires organization.', url: '', analysis: null });
    assert.equal(store.list().length, 2);
    const changed = store.save({ ...first, label: 'Senior welder' });
    assert.equal(changed.id, first.id);
    assert.equal(changed.createdAt, first.createdAt);
    assert.equal(store.list().find((item) => item.id === first.id).label, 'Senior welder');
    assert.equal(first.tracking.status, 'Saved');
    const tracking = { ...first.tracking, status: 'Applied', appliedOn: '2026-02-28',
      postedOn: '2026-02-01', deadlineOn: '2026-03-01', followUps: ['2026-03-05', '2026-03-02'] };
    const tracked = store.updateTracking(first.id, tracking);
    assert.deepEqual(tracked.tracking.followUps, ['2026-03-02', '2026-03-05']);
    assert.equal(store.save({ ...changed, label: 'Updated welder' }).tracking.status, 'Applied');
    assert.throws(() => store.updateTracking(first.id, { ...tracking, deadlineOn: '2026-02-30' }), /Invalid application/);
    assert.throws(() => store.updateTracking(first.id, { ...tracking, status: 'Saved' }), /Invalid application/);
    assert.throws(() => store.save({ ...first, url: 'file:///etc/passwd' }), /HTTP or HTTPS/);
    assert.throws(() => store.save({ ...first, id: 'missing' }), /no longer exists/);
    const backup = store.list();
    assert.throws(() => store.replace([backup[0], { ...backup[1], url: 'javascript:alert(1)' }]), /HTTP or HTTPS/);
    assert.equal(store.list().length, 2);
    store.delete(second.id);
    assert.equal(store.list().length, 1);
    store.replace(backup);
    assert.equal(store.list().length, 2);
    assert.equal(store.list().find((item) => item.id === first.id).tracking.status, 'Applied');
    const oldBackup = backup.map(({ tracking: _tracking, ...job }) => job);
    store.replace(oldBackup);
    assert.equal(store.list().find((item) => item.id === first.id).tracking.status, 'Saved');
    assert.throws(() => store.replace([backup[0], backup[0]]), /duplicate/);
    assert.equal(store.list().length, 2);
  } finally { store.close(); }
});
