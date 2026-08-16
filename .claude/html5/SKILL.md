---
name: html5
description: Build semantic, accessible, and compatible HTML5 interfaces
version: 1.0.0
category: frontend
dependencies: []
---

## Purpose

Use HTML5 to describe document structure, content, and native interaction accessibly before adding CSS or JavaScript.

## Core concepts

Use semantic landmarks: `header`, `nav`, `main`, `section`, `article`, `aside`, and `footer`. Use headings in order, labels tied to inputs, native buttons/links for their respective actions, tables only for tabular data, and native form controls/constraints.

## Project structure

Keep document shell and metadata in the app entry HTML. Components should own their meaningful markup; shared layout/landmarks belong in layout components or templates.

## Conventions

Set `lang`, a viewport meta tag, meaningful page title and description, one logical `h1`, labels for all controls, useful alt text, and visible text for error messages. Use `button` type explicitly in forms and a `<fieldset>/<legend>` for related controls.

## Patterns

```html
<main id="main-content">
  <section aria-labelledby="signup-title">
    <h1 id="signup-title">Create account</h1>
    <form novalidate>…</form>
  </section>
</main>
```

Use `required`, `type`, `autocomplete`, `min`, `max`, and `pattern` as progressive browser validation, while retaining server validation. Use ARIA only to fill native semantic gaps; `aria-live` is appropriate for asynchronous status/errors.

## Mistakes to avoid

Avoid div/button impersonation, clickable non-controls, placeholder-only labels, heading jumps, duplicate IDs, invalid nesting, tables for layout, and ARIA roles that conflict with native elements.

## Debugging

Use browser accessibility tree/inspector, keyboard-only navigation, HTML validator, screen-reader smoke checks, and device/browser testing. Verify form values and native constraint messages.

## Testing

Test semantic roles/names with DOM or React Testing Library, tab order and keyboard activation, form labels/error associations, and crucial flows in a browser test. Include HTML validation in CI when feasible.

## Security

HTML does not sanitize untrusted data. Escape output through the rendering framework, validate on the server, use CSP where configured, and never trust client-side constraints as authorization or validation.

## Performance

Keep the critical document simple, defer noncritical scripts, provide width/height for media to prevent layout shifts, use responsive images, and avoid huge inline payloads.

## Integration

React emits HTML; pair it with CSS for presentation and JavaScript for behavior. Express renders or serves it and must validate all submitted data.

## Good implementation

A login form uses `label`, email/password inputs with `autocomplete`, an associated error summary, a native submit button, and server-side validation feedback.

## Anti-patterns

Avoid redundant `role` attributes, text in images, `<a>` for JS actions, `<div tabindex="0">` controls, and hiding focus outlines without an accessible replacement.

## Load this skill

Load for markup, forms, accessibility, SEO/basic metadata, semantic reviews, or browser compatibility issues.
