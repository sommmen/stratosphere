export const SECTIONS = [
  ['statements', 'statement'],
  ['tenets', 'tenet'],
  ['non_goals', 'non_goal'],
  ['decisions', 'decision'],
  ['observations', 'observation'],
  ['exceptions', 'exception'],
  ['criteria', 'criterion'],
];

export const KIND_LABEL = {
  statement: 'statement',
  tenet: 'tenet',
  non_goal: 'non-goal',
  decision: 'decision',
  observation: 'observation',
  exception: 'exception',
  criterion: 'criterion',
};

export const isMandatory = entry => entry.data.strength === 'MUST' || entry.data.strength === 'MUST NOT';

export function collectEntries(doc) {
  const entries = [];
  for (const [section, kind] of SECTIONS) {
    (doc.data[section] ?? []).forEach((data, index) => {
      entries.push({ id: data.id, kind, section, data, doc, pointer: `/${section}/${index}` });
    });
  }
  return entries;
}
