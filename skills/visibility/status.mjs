// Visibility state: committed slugs per project, published version and hash per machine.
import fs from 'node:fs';
import path from 'node:path';

function readObject(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// {plan: {slug, url}} from <projectDir>/.guidebook/artifacts.json.
export function readSlugs(projectDir) {
  return readObject(path.join(projectDir, '.guidebook', 'artifacts.json'));
}

const publishedFile = (commonDir) => path.join(commonDir, 'guidebook', 'artifacts.json');

// {plan: {version, hash}} from <git common dir>/guidebook/artifacts.json; {} when missing or malformed.
export function readPublished(commonDir) {
  return readObject(publishedFile(commonDir));
}

export function writePublished(commonDir, plan, { version, hash }) {
  const file = publishedFile(commonDir);
  const all = readObject(file);
  all[plan] = { version, hash };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}
