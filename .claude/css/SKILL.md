---
name: css
description: Build maintainable, responsive, and accessible CSS
version: 1.0.0
category: frontend
dependencies: []
---

## Purpose

Use CSS to create responsive, legible interfaces with predictable component boundaries and low specificity.

## Core concepts

Understand cascade, inheritance, specificity, box model, normal flow, Flexbox, Grid, positioning, custom properties, typography, media/container queries, transitions, and reduced-motion preferences.

## Project structure

Keep global reset/tokens/base styles small. Co-locate component styles with components or use the existing styling system consistently. Define design tokens in `:root` and avoid unscoped page overrides.

## Conventions

Use mobile-first rules, classes with a consistent naming scheme, `box-sizing: border-box`, logical properties when helpful, `rem` for scalable type/spacing, and CSS variables for colors/space/radius. Prefer layout primitives over absolute positioning. Keep selectors shallow and avoid `!important`.

## Patterns

```css
:root { --space-3: .75rem; --surface: #fff; --text: #17202a; }
.card { display: grid; gap: var(--space-3); padding: 1rem; background: var(--surface); }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms; transition-duration: .01ms; } }
```

Use Grid for two-dimensional layouts and Flexbox for alignment/one-dimensional groups. Use `clamp()` for fluid but bounded typography and `minmax()` to avoid brittle breakpoint-only grids.

## Mistakes to avoid

Avoid fixed heights for dynamic content, magic negative margins, selector chains tied to DOM structure, color-only status, hover-only interactions, `100vh` assumptions on mobile, and animation without reduced-motion support.

## Debugging

Inspect computed styles, box model, stacking contexts, overflow, inherited properties, and responsive mode. Reduce to a minimal selector, then verify across target browsers and zoom levels.

## Testing

Use visual/browser tests for layout-critical components and manual checks for keyboard focus, 200% zoom, narrow screens, dark/high-contrast contexts where supported, and text overflow.

## Security

Do not interpolate untrusted strings into style attributes or CSS. Avoid loading untrusted remote styles; CSS cannot replace output sanitization or a content security policy.

## Performance

Avoid expensive layout thrashing, huge CSS bundles, broad universal animations, and animating layout properties. Prefer `transform`/`opacity` for motion and optimize only after browser profiling.

## Integration

CSS styles semantic HTML or React components. Coordinate state class names with JavaScript and ensure server-rendered/React UI has the same responsive behavior.

## Good implementation

A component uses tokenized spacing/colors, one root class, responsive Grid, `:focus-visible`, and a clear error state that includes icon/text rather than red alone.

## Anti-patterns

Avoid inline-style duplication, escalating specificity wars, framework overrides without understanding cascade layers, hiding content at breakpoints, and CSS that assumes a particular viewport/device.

## Load this skill

Load for styling, responsive layout, visual regression, typography, animations, specificity problems, or UI accessibility appearance.
