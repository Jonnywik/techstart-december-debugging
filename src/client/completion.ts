import type { CodeFiles } from '../shared/event';

export type CodeSuggestion = { label: string; insert: string; caret: number };
type Completion = { from: number; to: number; options: CodeSuggestion[] };
const words = (text: string) => text.split(' ');

const tags = words('a article aside body br button div fieldset footer form h1 h2 h3 head header html img input label legend li link main meta nav ol option p script section select small span strong style table tbody td textarea th thead title tr ul');
const attributes = words('alt aria-label checked class disabled for href id lang name placeholder readonly required role src style tabindex target title type value');
const properties = words('align-items background background-color border border-radius box-shadow color cursor display flex flex-direction flex-wrap font-family font-size font-weight gap grid-template-columns height justify-content line-height margin margin-bottom margin-top max-width min-height opacity overflow padding position text-align text-decoration transform visibility width z-index');
const values: Record<string, string> = {
  'align-items': 'center start end stretch baseline',
  display: 'block inline inline-block flex grid none',
  'flex-direction': 'row column row-reverse column-reverse',
  'flex-wrap': 'wrap nowrap',
  'justify-content': 'center start end space-between space-around space-evenly',
  overflow: 'auto hidden scroll visible',
  position: 'absolute fixed relative static sticky',
  'text-align': 'left right center justify',
  visibility: 'visible hidden',
};
const keywords = words('const let var if else for while function return async await try catch throw break continue switch case default true false null undefined document window console');
const methods = words('console.log console.warn console.error document.addEventListener document.createElement document.getElementById document.querySelector document.querySelectorAll JSON.parse JSON.stringify Math.max Math.min Number.isNaN Object.keys Object.values parseInt parseFloat setTimeout setInterval');

export function codeCompletions(file: keyof CodeFiles, source: string, cursor: number, explicit = false): Completion | null {
  const before = source.slice(Math.max(0, cursor - 512), cursor);
  const prefix = (file === 'js' ? before.match(/[\w$.]*$/) : before.match(/[\w-]*$/))?.[0] ?? '';
  if (!explicit && prefix.length < 2) return null;
  const suffix = source.slice(cursor).match(file === 'js' ? /^[\w$]+/ : /^[\w-]+/)?.[0] ?? '';
  const from = cursor - prefix.length;
  const to = cursor + suffix.length;
  const following = source.slice(to);
  let labels: string[];
  let property = false;
  let attribute = false;

  if (file === 'html') {
    const tag = before.slice(before.lastIndexOf('<'));
    if (/^<\/?[\w-]*$/.test(tag)) {
      labels = tags;
    } else {
      const unquoted = tag.replace(/"[^"]*"|'[^']*'/g, '');
      attribute = /^<[a-z][\w-]*\s/i.test(unquoted) && !/[>"']/.test(unquoted) && /\s[\w-]*$/.test(unquoted);
      if (!attribute) return null;
      labels = attributes;
    }
  } else if (file === 'css') {
    const block = source.lastIndexOf('{', cursor - 1);
    if (block <= source.lastIndexOf('}', cursor - 1)) return null;
    const start = Math.max(block, source.lastIndexOf(';', cursor - 1));
    const declaration = source.slice(start + 1, cursor).trimStart();
    const name = declaration.match(/^([\w-]+)\s*:\s*[\w-]*$/)?.[1];
    if (name) {
      if (!Object.hasOwn(values, name)) return null;
      labels = words(values[name]);
    } else {
      if (!/^[\w-]*$/.test(declaration)) return null;
      labels = properties;
      property = true;
    }
  } else {
    labels = [...keywords, ...methods];
  }

  const options: CodeSuggestion[] = [];
  for (const label of labels) {
    if (!label.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    const call = file === 'js' && methods.includes(label) && !/^\s*\(/.test(following);
    const insert = call ? `${label}()`
      : property && !/^\s*:/.test(following) ? `${label}: `
      : attribute && !/^\s*=/.test(following) && !['checked', 'disabled', 'readonly', 'required'].includes(label) ? `${label}=""`
      : label;
    if (insert === prefix + suffix) continue;
    const caret = insert.length - (call || insert.endsWith('=""') ? 1 : 0);
    options.push({ label, insert, caret });
    if (options.length === 6) break;
  }
  return options.length ? { from, to, options } : null;
}
