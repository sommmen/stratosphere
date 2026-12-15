import { encode } from '@toon-format/toon';

export const ROW_LIMIT = 10;
export const TEXT_LIMIT = 160;

export const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

export function preview(text, full) {
  const flat = oneLine(text);
  return full || flat.length <= TEXT_LIMIT ? flat : `${flat.slice(0, TEXT_LIMIT)}…`;
}

export function previewRows(rows, { full, keep, textKeys = [], label, limits }) {
  if (full) return rows;
  let shown = rows;
  if (rows.length > ROW_LIMIT) {
    const must = keep ? rows.filter(keep) : [];
    shown = rows.slice(0, ROW_LIMIT);
    for (const row of must) if (!shown.includes(row)) shown.push(row);
    if (shown.length < rows.length) limits.push(`${label}: showing ${shown.length} of ${rows.length}; use --full for all`);
  }
  let cut = 0;
  const out = shown.map(row => {
    const copy = { ...row };
    for (const key of textKeys) {
      const next = preview(copy[key], false);
      if (next !== oneLine(copy[key])) cut += 1;
      copy[key] = next;
    }
    return copy;
  });
  if (cut > 0) limits.push(`${label}: ${cut} text field(s) cut at ${TEXT_LIMIT} characters; use --full for the whole text`);
  return out;
}

export const emptyAware = rows => (rows.length === 0 ? '0 results' : rows);

export function renderJson(document) {
  return `${JSON.stringify(document)}\n`;
}

export function renderToon(document) {
  return `${encode(document)}\n`;
}

export function errorDocument(error) {
  const code = error.code ?? 'usage';
  return { ok: false, error: { code, message: error.message, ...(error.hint ? { hint: error.hint } : {}) } };
}
