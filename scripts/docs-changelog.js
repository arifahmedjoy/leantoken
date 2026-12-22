#!/usr/bin/env node
/**
 * Writes docs/changelog.md (the public version log on the docs site) from CHANGELOG.md.
 * Run by `npm version`, so every release updates the site's page. The "Unreleased" section is left out: the page lists releases only.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
const first = source.indexOf('\n## [');
let body = source.slice(first + 1);
body = body.replace(/^## \[Unreleased\]\n[\s\S]*?(?=^## \[)/m, ''); // released versions only
body = body.replace(/^\[Unreleased\]:.*\n/m, '');

const page = `---
title: Changelog
description: What changed in each LeanToken release.
---

# Changelog

Every release of [@arifahmedjoy/leantoken](https://www.npmjs.com/package/@arifahmedjoy/leantoken), newest first.
Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Check yours with \`lean --version\`.

${body.trimEnd()}
`;
fs.writeFileSync(path.join(root, 'docs', 'changelog.md'), page);
console.log('docs/changelog.md written');
