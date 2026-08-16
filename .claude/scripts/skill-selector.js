#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

// Keep signals task-oriented: explicit technology names and common implementation nouns.
const signals = {
  javascript: /\b(javascript|js|es6|async|promise|fetch|json)\b/i,
  react: /\b(react|jsx|component|hook|usestate|useeffect|frontend ui)\b/i,
  nodejs: /\b(node(?:\.js)?|npm|node runtime|filesystem|stream)\b/i,
  express: /\b(express|rest api|endpoint|route|middleware|controller|http api)\b/i,
  mongodb: /\b(mongodb|mongo|mongoose|objectid|collection|document database)\b/i,
  mysql: /\b(mysql|sql|query|join|relational database|migration)\b/i,
  html5: /\b(html5?|semantic html|form|aria|accessibility|seo)\b/i,
  css: /\b(css|stylesheet|responsive|flexbox|grid|media query|styling)\b/i,
  docker: /\b(docker|containeri[sz]e|dockerfile|compose|image|container)\b/i,
  fullstack: /\b(full[ -]?stack|mern|authentication|login|complete application|end[- ]to[- ]end)\b/i
};

export function selectSkills(task, suppliedManifest = manifest) {
  const selected = new Set();
  for (const [name, expression] of Object.entries(signals)) if (expression.test(task)) selected.add(name);
  if (selected.has('fullstack')) {
    selected.delete('fullstack');
    // The database choice stays explicit; MongoDB is the default only for a stated MERN task.
    ['react', 'html5', 'css', 'javascript', 'nodejs', 'express'].forEach((name) => selected.add(name));
    if (/\bmern\b/i.test(task)) selected.add('mongodb');
  }
  // A React UI nearly always needs markup and styling guidance, but the reverse is not true.
  if (selected.has('react')) ['html5', 'css'].forEach((name) => selected.add(name));
  const addDependencies = (name) => {
    for (const dependency of suppliedManifest.skills[name].dependencies) {
      if (!selected.has(dependency)) { selected.add(dependency); addDependencies(dependency); }
    }
  };
  [...selected].forEach(addDependencies);
  return [...selected].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const task = process.argv.slice(2).join(' ').trim();
  if (!task) { console.error('Usage: npm run skills:select -- "task description"'); process.exit(1); }
  const skills = selectSkills(task);
  console.log(JSON.stringify({ task, skills, files: skills.map((name) => manifest.skills[name].path) }, null, 2));
}

