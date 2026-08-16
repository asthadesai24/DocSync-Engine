---
name: react
description: Build, debug, test, and optimize modern React applications
version: 1.0.0
category: frontend
dependencies:
  - javascript
---

## Purpose

Use React for accessible, composable client interfaces. Prefer function components and hooks; keep rendering declarative and side effects isolated.

## Core concepts

Components receive immutable props and own local state. Use `useState` for UI state, `useEffect` only to synchronize with an external system, `useRef` for mutable non-render data/DOM, and Context for stable cross-cutting state. Use `useMemo`/`useCallback` only after identifying a real referential-performance need. Build custom hooks for reusable stateful behavior.

## Project structure

Use `src/components/`, `pages/`, `hooks/`, `services/`, `utils/`, `context/`, `assets/`, and `App.jsx`. Keep a feature's component, hook, test, and styles near one another when it reduces coupling.

## Conventions

Name components in PascalCase, hooks as `useX`, and handlers as `handleX`. Keep state minimal and derive values during render. Give lists stable IDs as keys, not array indexes. Keep API calls in service modules and make loading, empty, success, and error states visible.

## Patterns

```jsx
function Profile({ userId }) {
  const { data: user, error, loading } = useUser(userId);
  if (loading) return <p role="status">Loading profile…</p>;
  if (error) return <p role="alert">Could not load profile.</p>;
  return <article><h1>{user.name}</h1></article>;
}
```

Use controlled inputs with labels and field-level error text. Cancel/ignore stale requests in effects. Compose components through children and explicit props rather than giant conditional components. Place an Error Boundary around route-level regions.

## Mistakes to avoid

Avoid effect-driven derived state, mutating state, missing effect dependencies, network requests directly in render, prop drilling across many unrelated layers, and using Context as a high-frequency global store.

## Debugging

Use React DevTools to inspect props/state, verify render frequency and effect cleanup, and reproduce with a fixture response. Investigate stale closures, key changes, and Strict Mode's development-only effect checks.

## Testing

Test user-visible behavior with React Testing Library: render, interact, assert accessible output. Mock API boundaries, test loading/error/empty states, and use browser-level tests for crucial flows such as sign-in.

## Security

React escapes text by default; do not bypass it with untrusted `dangerouslySetInnerHTML`. Keep secrets server-side, validate on the server too, and protect auth state from XSS according to the application's session model.

## Performance

Profile before memoizing. Split large routes, virtualize truly long lists, preserve stable references only where consumers benefit, and prevent duplicate requests. Optimize images and avoid blocking first render.

## Integration

Load JavaScript, HTML5, and CSS with React. Add Express/Node and a database skill when the UI changes API-backed behavior; add Docker for deployment/container work.

## Good implementation

A page composes small presentational components, calls a custom hook that uses a service client, renders explicit request states, and submits validated form data to an Express endpoint.

## Anti-patterns

Avoid a single "god component", storing derived data in state, index keys for mutable lists, fetch waterfalls, and blanket `memo`/`useCallback` usage.

## Load this skill

Load for JSX, components, hooks, client-side state/forms, React tests, accessibility of React UI, or React build performance.
