// Test helper, not a test: a small structural check for the YAML files setup renders. No YAML library.
// Returns a list of problems; an empty list means the structure is sound.
const KEY = /^([A-Za-z_][\w.-]*):(?: |$)/;

export function yamlProblems(text, topLevel = ['name', 'on', 'permissions', 'jobs']) {
  const problems = [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const scopes = new Map(); // indent of a mapping's keys -> keys seen in it
  const top = [];
  let bodyOf = -1; // indent of the line that opened a block scalar, or -1
  lines.forEach((raw, i) => {
    const at = `line ${i + 1}`;
    if (raw.includes('\t')) problems.push(`${at}: tab`);
    const indent = raw.length - raw.trimStart().length;
    if (raw.trim() === '') return;
    if (bodyOf >= 0) {
      if (indent > bodyOf) return; // block scalar body: any text
      bodyOf = -1;
    }
    if (indent % 2 !== 0) problems.push(`${at}: indentation is not a multiple of two`);
    let s = raw.trim();
    if (s.startsWith('#')) return;
    let keyIndent = indent;
    if (s.startsWith('- ') || s === '-') {
      for (const k of scopes.keys()) if (k > indent) scopes.delete(k);
      scopes.delete(indent + 2);
      s = s.slice(1).trimStart();
      keyIndent = indent + 2;
      if (!KEY.test(s)) return; // a scalar item
    } else if (!KEY.test(s)) {
      problems.push(`${at}: not a comment, key, item or block scalar body: ${s}`);
      return;
    }
    const key = KEY.exec(s)[1];
    for (const k of scopes.keys()) if (k > keyIndent) scopes.delete(k);
    if (!scopes.has(keyIndent)) scopes.set(keyIndent, new Set());
    if (scopes.get(keyIndent).has(key)) problems.push(`${at}: duplicate key ${key}`);
    scopes.get(keyIndent).add(key);
    if (keyIndent === 0) top.push(key);
    if (/^[^#]*:\s+[|>][+-]?\d?\s*(#.*)?$/.test(s)) bodyOf = keyIndent;
  });
  for (const k of topLevel) if (top.filter((t) => t === k).length !== 1) problems.push(`top-level key ${k} must appear once`);
  if (/(?<!\$)\{\{/.test(text)) problems.push('unresolved {{');
  return problems;
}
