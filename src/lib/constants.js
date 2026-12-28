export const STATUS = {
  idea: { label: 'Raw idea', tone: 'mauve' },
  planned: { label: 'Planned', tone: 'blue' },
  building: { label: 'Building', tone: 'amber' },
  paused: { label: 'Paused', tone: 'gray' },
  shipped: { label: 'Shipped', tone: 'green' },
  archived: { label: 'Archived', tone: 'red' },
};

export const STATUS_ORDER = ['idea', 'planned', 'building', 'paused', 'shipped', 'archived'];
export const LIFECYCLE = ['idea', 'planned', 'building', 'shipped'];

export const GROUPS = {
  ideas: { label: 'Ideas', statuses: ['idea'] },
  ongoing: { label: 'Ongoing', statuses: ['planned', 'building', 'paused'] },
  built: { label: 'Built', statuses: ['shipped'] },
  archive: { label: 'Archive', statuses: ['archived'] },
};

export const groupOf = (status) =>
  Object.keys(GROUPS).find((g) => GROUPS[g].statuses.includes(status)) || 'ideas';

export const ACTIVE = ['planned', 'building'];
export const STALE_DAYS = 7;
export const NEGLECT_DAYS = 30;
