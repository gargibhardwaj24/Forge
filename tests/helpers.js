const DAY = 86400000;
export const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
export const project = (o = {}) => ({
  id: 'p1', name: 'Spyder', description: '', status: 'building', progress: 0, stack: [], links: [], currentFocus: '',
  nextAction: '', milestones: [], notes: '', createdAt: ago(60), lastWorkedAt: ago(10), reviewedAt: ago(20),
  snoozedUntil: null, shippedAt: null, timeline: [{ id: 'e0', at: ago(60), type: 'created', text: 'Idea captured' }], ...o,
});
export const repo = { fullName: 'me/spyder', name: 'spyder', url: 'https://github.com/me/spyder', homepage: '', pushedAt: ago(1), defaultBranch: 'main' };
export const commit = (sha, d, message) => ({ sha, date: ago(d), message, url: '' });
