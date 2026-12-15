import { isAlias, isMap, isPair, isScalar, isSeq, parseAllDocuments, visit } from 'yaml';

const clean = message => message.split('\n')[0].trim();

export function parseStrict(text) {
  const docs = parseAllDocuments(text, { uniqueKeys: true, merge: false });
  const problems = [];
  if (docs.length !== 1) {
    problems.push(`expected exactly one YAML document, found ${docs.length}`);
    return { problems };
  }
  const [doc] = docs;
  if (doc.directives.yaml.explicit && doc.directives.yaml.version !== '1.2') {
    return { problems: [`%YAML ${doc.directives.yaml.version} is not supported; only YAML 1.2 is allowed`] };
  }
  for (const warning of doc.warnings) {
    problems.push(warning.code === 'BAD_DIRECTIVE' ? `%YAML directive: ${clean(warning.message)}` : clean(warning.message));
  }
  for (const error of doc.errors) problems.push(clean(error.message));
  if (problems.length > 0) return { problems };

  visit(doc, {
    Alias() {
      problems.push('aliases are not allowed');
    },
    Node(_key, node) {
      if (node.anchor) problems.push('anchors are not allowed');
      if (node.tag) problems.push(`explicit tag ${node.tag} is not allowed`);
    },
    Pair(_key, pair) {
      const key = pair.key;
      if (!isScalar(key) || typeof key.value !== 'string') problems.push('map keys must be strings');
      else if (key.value === '<<') problems.push('merge keys are not allowed');
    },
  });
  if (problems.length > 0) return { problems: [...new Set(problems)] };
  if (isAlias(doc.contents) || isPair(doc.contents) || isSeq(doc.contents) || !isMap(doc.contents)) {
    return { problems: ['the document root must be a map'] };
  }
  return { value: doc.toJS(), problems };
}
