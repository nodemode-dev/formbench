# HASHOUT_LOG · frontend · FormRanker

Living log of all comment content, explainers, rationale, TODOs and removed code for the window. Source files stay comment-free; everything they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.1.0
Last updated: 2026-10-12 · scaffold: shell, router, registry, UI kit, tokens

---

## Org-navi-map

```
frontend/
├── index.html                  static shell (nav, top bar, slots, overlay roots), meta marker
├── package.json                vite 8.3.4, typescript 7.0.2, markdown-it 15.0.2, all pinned
├── tsconfig.json               strict, bundler resolution, JSON modules
├── vite.config.ts              127.0.0.1:5280, host false, proxy to the engine on 8280
├── oc_install(.bat)            npm install
├── boot_frontend(.bat)         npm run dev
├── public/
│   ├── prepaint.js             theme, role and signed-in state before first paint
│   ├── favicon.svg             ranking mark
│   └── fonts/                  Inter 4 variable (OFL 1.1) and its licence
└── src/
    ├── main.ts                 boot: shell, session, router, events, modules by glob
    ├── version.ts              VERSION constant
    ├── app/
    │   ├── registry.ts         views, shared components, panel contributions
    │   ├── router.ts           history routing, one persistent section per view
    │   ├── shell.ts            theme toggle, mobile nav, search, slots
    │   └── core-views.ts       /admin, /mod, /settings tab shells
    ├── engine/
    │   ├── client.ts           cmd(), EngineError, live event stream
    │   ├── session.ts          signed-in account, role mirror on <html>
    │   ├── catalog.ts          cached products.list
    │   └── types.ts            every DTO the engine returns
    ├── ui/
    │   ├── dom.ts              h(), keyed lists, patch helpers, delayed indicators
    │   ├── icons.ts            family icons.json plus FormRanker icons, currentColor SVG
    │   ├── overlay.ts          dialogs, popovers, toasts in the overlay roots
    │   ├── badges.ts           grade, observed and status pills, chips, avatars
    │   ├── fields.ts           form controls, product picker, segmented control
    │   ├── format.ts           relative times, numbers, percentages
    │   └── markdown.ts         markdown-it with raw HTML off
    ├── styles/
    │   ├── main.css            imports in order
    │   ├── fr-tokens.css       grade colours, layout sizes, hues for new products
    │   ├── base.css            Inter faces, reset, hidden scrollbars
    │   ├── fr-shell.css        side nav, top bar, slots, mobile drawer
    │   └── fr-ui.css           shared component classes
    └── modules/
        └── system/index.ts     admin panel: site rules
```

---

## Table of contents

- [index.html](#index-html)
- [public/prepaint.js](#public-prepaint)
- [src/app/router.ts](#src-app-router)
- [src/app/registry.ts](#src-app-registry)
- [src/styles/fr-shell.css](#src-styles-fr-shell)

---

## index.html {#index-html}

### index.html · static shell
- refers-to: index.html :: body
- kind: rationale
- logged: v0.1.0 · 2026-10-12

The navigation, top bar and slot boxes are static markup so the chrome paints complete before any script runs. Role-gated links and the sign-in versus account boxes are switched by CSS on `html[data-role]` and `html[data-signed-in]`, which `prepaint.js` sets from the last session, so nothing appears or shifts after load.

## public/prepaint.js {#public-prepaint}

### public/prepaint.js · cached identity
- refers-to: public/prepaint.js :: formranker-who
- kind: explainer
- logged: v0.1.0 · 2026-10-12

`formranker-who` holds `handle:role` from the last `account.me`. It only decides which chrome to paint first; the engine stays the authority, and `session.ts` corrects the attributes if the cookie expired.

## src/app/router.ts {#src-app-router}

### src/app/router.ts · persistent sections
- refers-to: src/app/router.ts :: rootFor, activate
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Each view mounts once into its own section and is hidden, never destroyed, when another view is active. Returning to a view keeps its scroll, filters and typed input, and nothing is rebuilt. Routes are ordered by static segments so `/reports/new` beats `/reports/:id`.

## src/app/registry.ts {#src-app-registry}

### src/app/registry.ts · provide and render
- refers-to: src/app/registry.ts :: provide, render, contribute
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Modules never import each other. A shared widget (comments, votes, follow, ticket) is provided by its owner and rendered by name; when the owner is absent the slot renders as a hidden placeholder, so a module can be removed without breaking the build.

## src/styles/fr-shell.css {#src-styles-fr-shell}

### src/styles/fr-shell.css · toggles hidden on desktop
- refers-to: src/styles/fr-shell.css :: .icon-btn.nav-toggle
- kind: warning-context
- logged: v0.1.0 · 2026-10-12

The selector carries `.icon-btn` on purpose: `.icon-btn` sets `display: inline-grid` later in the file, and a bare `.nav-toggle` rule lost to it, showing the phone-only buttons on desktop.
