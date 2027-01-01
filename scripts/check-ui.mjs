#!/usr/bin/env node
// Stops NEW hard-coded colours, gradients, shadows and animations from getting into the screens. What is already there
// is left alone: only lines being added are read, and a colour that was only moved or edited around doesn't count.
//   npm run check:ui            what is staged for the next commit (the pre-commit hook runs this)
//   npm run check:ui -- main    everything since origin/main
// A real exception (print layout, a picture): put  ui-ok: <reason>  in a comment on that line.
import { execFileSync } from 'node:child_process';

const base = process.argv[2];
const range = base ? [`origin/${base}...HEAD`] : ['--cached'];
const diff = execFileSync('git', ['diff', ...range, '-U0', '--no-color', '--no-ext-diff', '--', 'public', 'web', ':(exclude)public/ui', ':(exclude)public/animation.js', ':(exclude)public/forms'],
  { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const STYLE = /color|background|border|fill|stroke|outline|shadow|BRAND/i;
// A 3-character code only counts right after : " ' ( or , so "Job #692" is not taken for a colour.
const COLOUR = /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6})\b|(?<=[:"'`(,]\s?)#[0-9a-f]{3}\b|\brgba?\([^)]*\)/gi;
const OTHER = [[/@keyframes\s+[\w-]+/g, 'new animation'], [/(?:linear|radial)-gradient\(/g, 'gradient'], [/box-shadow\s*:\s*(?!none|inset 0 0 0|0 0 0 \d)[^;"'}]+/g, 'shadow']];
const comment = t => /^\s*(\/\/|\*|\/\*|<!--)/.test(t);
const find = text => {
  if (comment(text) || /ui-ok/.test(text)) return [];
  const out = STYLE.test(text) ? (text.match(COLOUR) || []).map(c => [c.toLowerCase().replace(/\s/g, ''), 'hard-coded colour']) : [];
  for (const [re, what] of OTHER) for (const m of text.match(re) || []) out.push([m.trim().slice(0, 60), what]);
  return out;
};

const files = new Map(); let file = null, n = 0;
for (const line of diff.split('\n')) {
  if (line.startsWith('+++ ')) { file = line.startsWith('+++ b/') ? line.slice(6) : null; if (file) files.set(file, { gone: new Map(), added: [] }); continue; }
  if (line.startsWith('--- ') || !file) continue;
  const hunk = /^@@ -\S+ \+(\d+)/.exec(line); if (hunk) { n = +hunk[1]; continue; }
  const f = files.get(file);
  if (line[0] === '-') for (const [v] of find(line.slice(1))) f.gone.set(v, (f.gone.get(v) || 0) + 1);
  else if (line[0] === '+') { for (const [v, what] of find(line.slice(1))) f.added.push({ v, what, n }); n++; }
}
const bad = [];
for (const [name, f] of files) for (const a of f.added) {
  const left = f.gone.get(a.v) || 0;
  if (left) f.gone.set(a.v, left - 1); else bad.push(`  ${name}:${a.n}  ${a.what}: ${a.v}`);
}
if (!bad.length) { console.log('UI check: OK'); process.exit(0); }
console.error(`UI check: ${bad.length} new style(s) outside the style guide\n${bad.slice(0, 25).join('\n')}${bad.length > 25 ? `\n  ... and ${bad.length - 25} more` : ''}
Fix: use the ui- classes (public/ui/components.css, see /ui/guide.html) or a colour name such as var(--i-ok).
A real exception (print layout, a picture): add  ui-ok: <reason>  in a comment on that line.`);
process.exit(1);
