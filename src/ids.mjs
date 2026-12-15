const ID = /^([A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*)-([0-9]{3,})$/;
export const NAMESPACE = /^[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*$/;

export function parseId(id) {
  const match = ID.exec(id);
  if (!match) return undefined;
  const sequence = BigInt(match[2]);
  return sequence === 0n ? undefined : { namespace: match[1], sequence };
}

export function formatId(namespace, sequence) {
  return `${namespace}-${String(sequence).padStart(3, '0')}`;
}