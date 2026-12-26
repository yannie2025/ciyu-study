'use strict';

const fs = require('node:fs');

/**
 * Line-oriented CHANGELOG.md extractor for GitHub Release notes.
 * Avoids the multiline `$` regex pitfall that truncated notes to only the heading line.
 */
function extractReleaseNotes(markdown, tag) {
  const cleanTag = String(tag || '').trim().replace(/^v/iu, '');
  if (!cleanTag) {
    throw new Error('Release tag is required to extract release notes');
  }
  const normalized = String(markdown || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const escaped = cleanTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingRe = new RegExp(`^##\\s+v?${escaped}(?:\\s|$)`, 'u');
  const nextHeadingRe = /^##\s+v?\d+\.\d+\.\d+(?:\s|$)/u;

  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (headingRe.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start < 0) {
    throw new Error(`Version v${cleanTag} heading not found in CHANGELOG.md`);
  }

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (nextHeadingRe.test(lines[i])) {
      end = i;
      break;
    }
  }

  const section = lines.slice(start, end).join('\n').trim();
  const bodyLines = section.split('\n').slice(1).filter(l => l.trim().length > 0);
  if (bodyLines.length === 0) {
    throw new Error(`Version v${cleanTag} section in CHANGELOG.md has no release body`);
  }
  return section;
}

if (require.main === module) {
  const [, , tag, changelogPath = 'CHANGELOG.md', outPath] = process.argv;
  const md = fs.readFileSync(changelogPath, 'utf8');
  const notes = extractReleaseNotes(md, tag);
  if (outPath) {
    fs.writeFileSync(outPath, notes + '\n', 'utf8');
  } else {
    process.stdout.write(notes + '\n');
  }
}

module.exports = { extractReleaseNotes };
