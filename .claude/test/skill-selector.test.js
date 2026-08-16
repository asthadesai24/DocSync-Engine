import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSkills } from '../scripts/skill-selector.js';

test('selects the login stack and dependency closure', () => {
  assert.deepEqual(selectSkills('Create a login page with MongoDB authentication'), ['css', 'express', 'html5', 'javascript', 'mongodb', 'nodejs', 'react']);
});
test('selects only Docker for containerization', () => {
  assert.deepEqual(selectSkills('Containerize the application with Docker Compose'), ['docker']);
});
test('selects only MySQL for an SQL optimization task', () => {
  assert.deepEqual(selectSkills('Optimize this MySQL SQL query'), ['mysql']);
});
test('selects a complete MERN stack', () => {
  assert.deepEqual(selectSkills('Generate a MERN full-stack application'), ['css', 'express', 'html5', 'javascript', 'mongodb', 'nodejs', 'react']);
});
