const cache = new Map();

export function globToRegExp(glob) {
  let re = cache.get(glob);
  if (re) return re;
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { source += '(?:.*/)?'; i += 2; } else { source += '.*'; i += 1; }
    } else if (ch === '*') source += '[^/]*';
    else source += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  re = new RegExp(`^${source}$`);
  cache.set(glob, re);
  return re;
}

export function matchSelector(selector, proposal) {
  if (!selector) return { matched: true, reasons: ['unscoped'] };
  if (selector.kinds && !selector.kinds.includes(proposal.kind)) return { matched: false, reasons: [] };
  const reasons = [];
  for (const glob of selector.paths ?? []) {
    for (const path of proposal.paths) if (globToRegExp(glob).test(path)) reasons.push(`path ${path} matches ${glob}`);
  }
  for (const keyword of selector.keywords ?? []) {
    if (proposal.keywordText.includes(keyword.toLowerCase())) reasons.push(`keyword ${JSON.stringify(keyword)} found`);
  }
  if (!selector.paths && !selector.keywords) return { matched: true, reasons: [`kind ${proposal.kind}`] };
  return { matched: reasons.length > 0, reasons: reasons.slice(0, 5) };
}
