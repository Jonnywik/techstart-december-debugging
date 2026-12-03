export type TokenKind = 'comment' | 'string' | 'keyword' | 'number' | 'tag' | 'attr' | 'property' | 'punctuation' | 'plain';
type Token = { kind: TokenKind; text: string };
type Emit = (kind: TokenKind, text: string) => void;

const keywords = new Set('as async await break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield'.split(' '));

// Quoted strings stop at the end of the line, so a missing quote does not recolour the rest of a file.
const quoted = String.raw`"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?`;
const blockComment = String.raw`\/\*[\s\S]*?(?:\*\/|$)`;

const jsPattern = new RegExp([
  String.raw`(?<comment>\/\/[^\r\n]*|${blockComment})`,
  // A slash opens a regular expression only where a value can start. Otherwise it divides.
  String.raw`(?<string>${quoted}|\x60(?:\\[\s\S]|[^\x60\\])*\x60?|(?=\/)(?<=(?:^|[(,=:[!&|?{};])\s*)\/(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*)`,
  String.raw`(?<word>[\p{ID_Start}$_][\p{ID_Continue}$]*)`,
  String.raw`(?<number>(?:0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)n?)`,
  String.raw`(?<punctuation>[{}()[\];,.:?!=+\-*/%<>&|^~]+?)`,
  String.raw`(?<plain>\s+|[\s\S])`,
].join('|'), 'gu');

function scanJs(source: string, emit: Emit) {
  for (const match of source.matchAll(jsPattern)) {
    const [kind, text] = Object.entries(match.groups!).find(([, value]) => value !== undefined)!;
    emit(kind === 'word' ? keywords.has(text) ? 'keyword' : 'plain' : kind as TokenKind, text);
  }
}

const cssPattern = new RegExp([
  String.raw`(?<comment>${blockComment})`,
  String.raw`(?<string>${quoted})`,
  String.raw`(?<keyword>@[\w-]+)`,
  String.raw`(?<punctuation>[{}();,:])`,
  String.raw`(?<space>\s+)`,
  String.raw`(?<word>(?:\\.|[^\s{}();,:"'/@\\])+)`,
  String.raw`(?<plain>[\s\S])`,
].join('|'), 'g');
// Reads ahead to the character that ends a statement: "{" means the statement is a selector or an at-rule.
const cssStatement = new RegExp(String.raw`(?:${blockComment}|${quoted}|[^{};"'/]|\/)*`, 'y');
const cssNumber = /^(?:[+-]?(?:\d*\.)?\d+(?:[a-z]+|%)?|#[\da-f]{3,8})!?/i;

function scanCss(source: string, emit: Emit) {
  let start = true;
  let selector = false;
  let propertyPosition = false;
  for (const match of source.matchAll(cssPattern)) {
    const [group, text] = Object.entries(match.groups!).find(([, value]) => value !== undefined)!;
    const blank = group === 'space' || group === 'comment';
    if (start && !blank) {
      cssStatement.lastIndex = match.index;
      cssStatement.exec(source);
      selector = source[cssStatement.lastIndex] === '{' && text[0] !== '@';
      propertyPosition = !selector;
      start = false;
    }
    let kind: TokenKind;
    if (group === 'space') kind = 'plain';
    else if (group !== 'word') kind = group as TokenKind;
    else if (selector) kind = 'tag';
    else if (propertyPosition && /^\s*:/.test(source.slice(match.index + text.length, match.index + text.length + 80))) kind = 'property';
    else kind = cssNumber.test(text) ? 'number' : 'plain';
    emit(kind, text);
    if (!blank) {
      propertyPosition = text === '(';
      if (text === '{' || text === '}' || text === ';') start = true;
    }
  }
}

const htmlOpen = /(<!--[\s\S]*?(?:-->|$))|(<[/!]?)([a-z][^\s/<>]*)|[^<]+|</giy;
const htmlInside = /(?<space>\s+)|(?<end>\/?>)|(?<equals>=\s*)(?<value>"[^"]*"?|'[^']*'?|[^\s"'<>]+)?|(?<string>"[^"]*"?|'[^']*'?)|(?<attr>[^\s"'<>/=]+)|(?<other>\/)/y;

function scanHtml(source: string, emit: Emit) {
  let at = 0;
  while (at < source.length) {
    htmlOpen.lastIndex = at;
    const [text, comment, bracket, name] = htmlOpen.exec(source)!;
    at += text.length;
    if (comment) emit('comment', comment);
    else if (!name) emit('plain', text);
    else {
      emit('punctuation', bracket);
      emit('tag', name);
      let closed = false;
      while (!closed) {
        htmlInside.lastIndex = at;
        const groups = htmlInside.exec(source)?.groups;
        if (!groups) break;
        at = htmlInside.lastIndex;
        if (groups.space) emit('plain', groups.space);
        if (groups.end) emit('punctuation', groups.end);
        if (groups.equals) emit('punctuation', groups.equals);
        if (groups.value) emit('string', groups.value);
        if (groups.string) emit('string', groups.string);
        if (groups.attr) emit('attr', groups.attr);
        if (groups.other) emit('punctuation', groups.other);
        closed = Boolean(groups.end);
      }
      const embedded = name.toLowerCase();
      if (closed && bracket === '<' && (embedded === 'style' || embedded === 'script')) {
        const closing = new RegExp(`</${embedded}`, 'gi');
        closing.lastIndex = at;
        const end = closing.exec(source)?.index ?? source.length;
        (embedded === 'style' ? scanCss : scanJs)(source.slice(at, end), emit);
        at = end;
      }
    }
  }
}

const scanners = { html: scanHtml, css: scanCss, js: scanJs };

/** Splits source into coloured tokens. Joining the token texts returns the source unchanged. */
export function highlight(file: 'html' | 'css' | 'js', source: string): Token[] {
  const tokens: Token[] = [];
  scanners[file](source, (kind, text) => {
    const last = tokens.at(-1);
    if (last?.kind === 'plain' && kind === 'plain') last.text += text;
    else if (text) tokens.push({ kind, text });
  });
  return tokens;
}
