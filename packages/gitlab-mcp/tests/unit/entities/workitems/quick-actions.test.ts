import {
  certainQuickActionLines,
  quickActionLines,
} from '../../../../src/entities/workitems/quick-actions';

const possible = (body: string) => [...quickActionLines(body, ['markdown'])];
const certain = (body: string) => [...certainQuickActionLines(body, 'markdown')];
const LS = String.fromCharCode(0x2028);

// GitLab 16.7+ takes a command only from a top-level paragraph (QuickActionFilter keeps the
// document's top-level <p> nodes). Possible lines decide whether text is refused; certain
// lines are the commands GitLab skips when they were already in the old description, so a
// line must never be certain while GitLab may leave it inert.
describe('Markdown command lines', () => {
  // The block structure is followed, and a top-level paragraph line is both possible and certain.
  it.each([
    ['an HTML block ended by a blank line', '<div>\n\n/close'],
    ['a one-line HTML comment', '<!-- x -->\n/close'],
    ['a raw HTML block closed by its end tag', '<pre>\n\n/open\n</pre>\n/close'],
    ['a list closed by a blank line', '- item\n\n/close'],
    ['a list item whose fence ends with the item', '1. item\n   ```\n\n/close'],
    ['a block quote closed by a blank line', '> quote\n\n/close'],
    ['a heading', '# Title\n/close'],
    ['a heading that ends a quote', '> quote\n# Title\n/close'],
    ['a thematic break', '* * *\n/close'],
    ['indented code', '    code\n/close'],
    ['an indented paragraph continuation', 'text\n    more\n/close'],
    ['an ordered marker that cannot interrupt a paragraph', 'text\n2. x\n/close'],
    ['a quote that ends a list', '- a\n> q\n\n/close'],
    ['a setext heading before it', 'Title\n===\n/close'],
    ['an empty list item', '-\n\n/close'],
    // CommonMark 0.31 5.3: an empty item cannot interrupt a paragraph, which goes on.
    ['an empty ordered item inside a paragraph', 'text\n1.\n/close'],
    ['a block quote of several lines', '> quote\n> more\n\n/close'],
    ['a lazy quote line', '> quote\ntext\n\n/close'],
    ['a lazy list line', '- a\ntext\n\n/close'],
    ['a tab-indented paragraph continuation', 'text\n\t# more\n/close'],
  ])('takes the command after %s as certain', (_case, body) => {
    expect(possible(body)).toEqual(['/close']);
    expect(certain(body)).toEqual(['/close']);
  });

  // Lines GitLab leaves inert are neither possible nor certain.
  it.each([
    ['an HTML block', '<div>\n/close\n</div>'],
    ['an HTML block interrupting a paragraph', 'text\n<div>\n/close'],
    ['a multi-line HTML comment', '<!--\n/close\n-->'],
    ['a setext heading', '/close\n---'],
    ['a fence ending a list', '- item\n```\n/close\n```'],
    ['inline code across lines', 'text `\n/close\n` text'],
  ])('finds no command in %s', (_case, body) => {
    expect(possible(body)).toEqual([]);
    expect(certain(body)).toEqual([]);
  });

  // Where the structure is not followed to the end, a command line stays possible, so text
  // holding it is refused, and is never certain, so an edit cannot rely on GitLab skipping it.
  it.each([
    ['a lazy line after a list item', '- item\n/close'],
    ['a lazy line after a quote', '> quote\n/close'],
    ['a list that interrupts a paragraph', 'text\n1. x\n/close'],
    ['a list starting at 01', 'text\n01. x\n/close'],
    ['a table', 'a\n| --- |\n/close'],
    ['a possible link reference definition', '[ref]: /x\n/close'],
    ['raw HTML in the paragraph', 'see <b>\n/close'],
    // GitLab 16.7 to 17.x read only the paragraph's direct text nodes, so a line inside
    // emphasis, a link or math spanning lines is not one of them.
    ['strong emphasis spanning lines', 'example **a\n/close\nb**'],
    ['emphasis spanning lines', 'example _a\n/close\nb_'],
    ['strikethrough spanning lines', 'example ~~a\n/close\nb~~'],
    ['link text spanning lines', '[a\n/close\nb](https://example.com)'],
    ['inline math spanning lines', 'example $a\n/close\nb$'],
    ['an autolink, which the rule for raw HTML covers too', '<https://example.com>\n/close'],
    ['an HTML tag inside the paragraph', 'text\n<span>\n/close'],
    ['a description list', 'text\n: def\n/close'],
    ['front matter', '---\ntitle: x\n---\n/close'],
    ['front matter after blank lines, closed by ...', '\n \n+++ toml\ntitle\n...\n/close'],
    ['front matter after an encoding line', '# coding: utf-8\n;;;\n{}\n---\n/close'],
    // U+2028 is an ordinary character to CommonMark and to GitLab's RE2 patterns, whose \s
    // is ASCII; JavaScript's . and \s treat it as a line terminator and as whitespace.
    ['a list item holding U+2028', `- example${LS}text\n/close`],
    ['front matter whose language holds U+2028', `---${LS}x\ny\n---\n/close`],
    // Gitlab::UntrustedRegexp::BACKSLASH_R also ends a delimiter line at VT, FF, NEL, U+2028
    // or U+2029, wherever they stand on the line.
    ['front matter closed before U+2028', `---\n/close\n---${LS}tail`],
    ['front matter closed before a form feed', '---\n/close\n...\ftail'],
    ['front matter opened before a form feed', '--- \fjunk\n/close\n\n---\n\n/x'],
    ['a byte order mark, which front matter may follow', String.fromCharCode(0xfeff) + 'x\n/close'],
    ['a processing instruction', '<?php\n\n/close'],
    ['a tag that may start an HTML block', '<span>\n/close'],
    ['a block tag of only some CommonMark versions', '<search>\n\n/close'],
    ['a tab after a list marker', '-\tx\n\n  ```\n/close'],
    ['a >>> quote', '>>>\n\n/close\n\n>>>'],
    ['a >>> quote in a block quote', '> q\n>>>\n/close'],
    ['a processing instruction after a quote', '> q\n<?x\n\n/close'],
    ['a processing instruction after a list item', '- a\n<?x\n\n/close'],
    ['a >>> quote after a list', '- a\n\n>>>\n/close\n>>>'],
    ['a lazy ordered line with another item width', '- a\n10. b\n\n  ```\n/close\n  ```'],
    ['a tab after a later list marker', '- a\n-\tb\n/close'],
    // Indented four columns, the break is a lazy paragraph line of the quote, not a block.
    ['an indented thematic break in a quote', '> q\n    * * *\n/close'],
  ])('keeps the command after %s possible but not certain', (_case, body) => {
    expect(possible(body)).toContain('/close');
    expect(certain(body)).toEqual([]);
  });

  // An inline element holding a line's start opens before it: syntax on the command line
  // itself, or after it, cannot hide the command.
  it('keeps a command certain when inline syntax only follows its start', () => {
    expect(
      certain('Steps\n/label ~bug ~"needs *review*"\nSee [docs](https://example.com)'),
    ).toEqual(['/label ~bug ~"needs *review*"']);
  });

  // CommonMark 0.31 5.2: with five or more spaces after the marker the content column is one
  // past it, so the indented fence below stays in the item and ends with it.
  it('places the content column one past a marker followed by five spaces', () => {
    expect(certain('-      code\n\n  ```\n\n/close')).toEqual(['/close']);
  });

  // Front matter needs its closing delimiter (Gitlab::FrontMatter); without one the first
  // line is a thematic break and the rest is ordinary Markdown.
  it.each([
    ['---\n\n```sh\n/usr/bin/env node\n```', []],
    ['+++\ntext\n\n/close', ['/close']],
  ])('reads %j as Markdown when the front matter is never closed', (body, lines) => {
    expect(possible(body)).toEqual(lines);
    expect(certain(body)).toEqual(lines);
  });

  // A paragraph of a few hundred thousand command lines still fits the description limit.
  it('scans a paragraph with more command lines than a call takes arguments', () => {
    expect(certain('/a\n'.repeat(300_000))).toHaveLength(300_000);
  });
});

describe('pattern command lines', () => {
  // GitLab's pre-16.7 pattern is ported exactly, so whatever it finds is certain.
  it('takes every line the pattern finds as certain', () => {
    expect([...certainQuickActionLines('text\n/close\n```\n/open\n```', 'patterns')]).toEqual([
      '/close',
    ]);
  });
});
