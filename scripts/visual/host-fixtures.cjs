'use strict';

/**
 * Maintainable development-only host environment fixtures simulating real Obsidian
 * default, typography-heavy, community-conflict, and forced-colors environments
 * without bundling any proprietary third-party stylesheets.
 */
const HOST_FIXTURES = [
  {
    id: 'default',
    label: 'Default Obsidian-like Host',
    css: `
      body { --font-text: Arial, sans-serif; --font-interface: Arial, sans-serif; }
      h3, button { font-family: var(--font-interface); }
    `,
    forcedColors: false,
  },
  {
    id: 'typography',
    label: 'Typography-Override Host Theme',
    css: `
      body {
        --font-text: "Helvetica Neue", Arial, sans-serif;
        --font-interface: "Helvetica Neue", Arial, sans-serif;
        --font-monospace: Menlo, monospace;
        line-height: 1.9;
      }
      h1, h2, h3, h4 { font-family: var(--font-text); letter-spacing: 0.08em; line-height: 1.9; }
      button, input, select { font-family: var(--font-interface); line-height: 1.8; }
    `,
    forcedColors: false,
  },
  {
    id: 'community-conflict',
    label: 'Community Theme Conflict Stress Fixture',
    css: `
      body.theme-light {
        --background-primary: #f6f4ef;
        --background-secondary: #ece8de;
        --text-normal: #24211c;
        --text-muted: #5a5448;
        --interactive-accent: #7c3aed;
        --interactive-accent-hover: #6d28d9;
      }
      body.theme-dark {
        --background-primary: #15171c;
        --background-secondary: #1e2128;
        --text-normal: #e8eaef;
        --text-muted: #9da4b4;
        --interactive-accent: #a78bfa;
        --interactive-accent-hover: #8b5cf6;
      }
      button {
        border-radius: 2px;
        box-shadow: 0 2px 6px rgba(0,0,0,0.2);
        border: 1px solid rgba(120,120,120,0.45);
      }
      input[type="search"], input[type="text"] {
        border-radius: 0;
        background: rgba(128,128,128,0.2);
      }
    `,
    forcedColors: false,
  },
  {
    id: 'forced-colors',
    label: 'Forced-Colors High Contrast Host',
    css: `
      body { --font-text: Arial, sans-serif; --font-interface: Arial, sans-serif; }
    `,
    forcedColors: true,
  },
];

module.exports = { HOST_FIXTURES };
