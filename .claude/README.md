# Full-Stack Development Skills System

This is a reusable, Claude Code-compatible skill pack. [`../CLAUDE.md`](../CLAUDE.md) is the project instruction entry point; it directs Claude Code to this canonical `/skills` directory. Each skill begins with YAML metadata and contains practical implementation, review, debugging, testing, security, and performance guidance.

## Use it

Ask Claude Code to inspect the project, select skills, read their `SKILL.md` files, then implement the task. The automated selector is deterministic and includes declared dependencies:

```powershell
npm run skills:select -- "Create a login page with MongoDB authentication"
npm run skills:select -- "Containerize the application"
npm run skills:select -- "Optimize this MySQL query"
```

Expected examples:

| Task | Skills |
| --- | --- |
| React component/page | react, javascript, html5, css |
| MongoDB login | react, html5, css, javascript, nodejs, express, mongodb |
| SQL optimization | mysql |
| Containerize existing app | docker |
| Generate MERN app | react, html5, css, javascript, nodejs, express, mongodb |

The selector is an aid, not a substitute for repository inspection. Add Docker to a selected stack when container files or runtime deployment are part of the request. Select either MongoDB or MySQL unless the requirement explicitly calls for both.

## Files

| File | Role |
| --- | --- |
| `manifest.json` | Canonical skill registry and dependency definitions |
| `<technology>/SKILL.md` | Loadable technology guidance |
| `fullstack/SKILL.md` | Cross-skill contracts and project generation workflow |
| `../scripts/skill-selector.js` | CLI and importable selection logic |
| `../scripts/validate-skills.js` | Directory, metadata, section, and dependency validation |
| `../test/skill-selector.test.js` | Selection behavior tests |

## Generate a new application

For a new MERN application, read `fullstack`, `react`, `html5`, `css`, `javascript`, `nodejs`, `express`, `mongodb`, and `docker`. Generate the frontend and backend directory structure described in `fullstack/SKILL.md`; expose a health endpoint; define environment names in `.env.example`; add input validation/error contracts; declare database indexes; then add Dockerfiles, Compose health checks, tests, and README run instructions.

For a SQL stack, replace `mongodb` with `mysql`, and use migrations, foreign keys, parameterized queries, and a connection pool.

## Agent operating contract

Before and during any code task, the agent must:

1. Inspect the repository and follow reasonable existing conventions.
2. Identify and load the smallest relevant skill set and declared dependencies.
3. Make the smallest safe change; validate inputs and handle errors explicitly.
4. Consider authorization, secrets, injection, data exposure, indexes, pagination, and blocking work as applicable.
5. Add focused tests for important behavior and run relevant commands.
6. Report changed files, assumptions, actual test results, and remaining risks. Never say a test passed unless it ran.

## Maintain the pack

After editing a skill or the manifest, run:

```powershell
npm run skills:validate
npm run test:skills
```

The validator requires every registered skill to have complete metadata and all fourteen practical sections, verifies every declared dependency exists, and enforces the React/Node/Express dependency contract.
