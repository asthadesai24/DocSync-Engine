#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const required = ['name:', 'description:', 'version:', 'category:', 'dependencies:', '## Purpose', '## Core concepts', '## Project structure', '## Conventions', '## Patterns', '## Mistakes to avoid', '## Debugging', '## Testing', '## Security', '## Performance', '## Integration', '## Good implementation', '## Anti-patterns', '## Load this skill'];
const errors = [];
for (const [name, skill] of Object.entries(manifest.skills)) {
  for (const dependency of skill.dependencies) if (!manifest.skills[dependency]) errors.push(`${name}: unknown dependency ${dependency}`);
  const file = path.join(root, skill.path);
  if (!fs.existsSync(file)) { errors.push(`${name}: missing ${skill.path}`); continue; }
  const text = fs.readFileSync(file, 'utf8');
  for (const marker of required) if (!text.includes(marker)) errors.push(`${name}: missing required section ${marker}`);
  const metadata = text.match(/^---\n([\s\S]*?)\n---/);
  if (!metadata || !metadata[1].includes(`name: ${name}`)) errors.push(`${name}: invalid YAML metadata`);
}
const expected = { react: ['javascript'], nodejs: ['javascript'], express: ['javascript', 'nodejs'], mongodb: [], mysql: [], docker: [] };
for (const [name, dependencies] of Object.entries(expected)) {
  const actual = manifest.skills[name]?.dependencies ?? [];
  if (JSON.stringify(actual) !== JSON.stringify(dependencies)) errors.push(`${name}: dependency contract is invalid`);
}
if (errors.length) { console.error(`Skills validation failed:\n- ${errors.join('\n- ')}`); process.exit(1); }
console.log(`Validated ${Object.keys(manifest.skills).length} skills and dependency contracts.`);

