import { parseVersion } from '../../utils/version';
import { currentInstance } from '../instance-version';

/**
 * How GitLab finds the quick actions of a note or description: from 16.7 in the top-level
 * paragraphs of the Markdown document, before that with patterns over the raw text.
 */
export type QuickActionSyntax = 'markdown' | 'patterns';

/** A line that may be a command, and whether GitLab surely takes it as one. */
interface CommandLine {
  line: string;
  certain: boolean;
}

const COMMAND = /^\/[A-Za-z]/;
const BLANK = /^[ \t]*$/;
// CommonMark 0.31 4.5: a fence is indented up to 3 spaces; the info string after it may
// hold any character but a line ending, U+2028 included.
const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})/;
// CommonMark 0.31 4.5: a closing fence is indented up to 3 spaces and followed only by spaces or tabs.
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
// [\s\S], not .: U+2028 and U+2029 are ordinary characters to CommonMark.
const LIST_MARKER = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t][\s\S]*)?$/;
const BLOCK_QUOTE = /^ {0,3}>/;
// GitLab's multiline block quote: >>> lines enclose blocks that may hold blank lines.
const MULTILINE_QUOTE = /^ {0,3}>>>/;
// Gitlab::FrontMatter::PATTERN_UNTRUSTED: after an optional line holding "coding:" and
// leading whitespace, a delimiter line (an optional language after it) opens front matter,
// and the first later line holding any delimiter or ... closes it. The pattern runs in RE2,
// whose \s is ASCII only ([\t\n\f\r ]), so the classes below spell that set out. A delimiter
// line ends at BACKSLASH_R, which besides LF takes VT, FF, NEL, U+2028 and U+2029 anywhere
// on the line; the opener's language may run up to one of them.
// U+2028 and U+2029 are built from their codes to keep the source ASCII.
const LINE_BREAKS = String.raw`\v\f\x85${String.fromCodePoint(0x2028, 0x2029)}`;
const FRONT_MATTER_OPEN = new RegExp(
  String.raw`^(?:---|\+\+\+|;;;)[ \t]*[^\t\f\r ]*?(?:$|[${LINE_BREAKS}])`,
);
const FRONT_MATTER_CLOSE = new RegExp(
  String.raw`^(?:---|\+\+\+|;;;|\.{3})[\t\f ]*(?:$|[${LINE_BREAKS}])`,
);
const WHITESPACE_LINE = /^[\t\n\f\r ]*$/;
const BYTE_ORDER_MARK = 0xfeff;

/** Whether front matter opens at line `from` or after the whitespace lines from there. */
function frontMatterFrom(lines: string[], from: number): boolean {
  let open = from;
  while (open < lines.length && WHITESPACE_LINE.test(lines[open])) open++;
  if (open >= lines.length || !FRONT_MATTER_OPEN.test(lines[open])) return false;
  for (let i = open + 1; i < lines.length; i++) if (FRONT_MATTER_CLOSE.test(lines[i])) return true;
  return false;
}

/**
 * Whether the text may open with front matter, which GitLab renders as code. A BOM is
 * treated as a possible start of it; delimiters count only as a closed pair.
 */
function opensFrontMatter(lines: string[]): boolean {
  if (lines[0].codePointAt(0) === BYTE_ORDER_MARK) return true;
  return frontMatterFrom(lines, 0) || (lines[0].includes('coding:') && frontMatterFrom(lines, 1));
}

// CommonMark 0.31 4.6, HTML block start conditions. 1 ends at a closing tag, 2 at -->,
// 6 and 7 at a blank line; 6 may interrupt a paragraph, 7 may not.
const HTML_RAW = /^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/i;
const HTML_RAW_END = /<\/(?:pre|script|style|textarea)>/i;
const HTML_COMMENT = /^ {0,3}<!--/;
// Conditions 3-5 (<?, <!X, <![CDATA[): rare, and their ends are not modelled.
const HTML_UNMODELLED = /^ {0,3}<(?:\?|![A-Za-z]|!\[CDATA\[)/;
const HTML_TAG = /^ {0,3}<\/?([A-Za-z][A-Za-z0-9-]*)(?:[ \t>]|\/>|$)/;
// A line a condition 7 tag may start: a tag name followed by whitespace, / or >.
const HTML_TAG_LIKE = /^ {0,3}<\/?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)/;
const HTML_BLOCK_TAGS = new Set(
  (
    'address article aside base basefont blockquote body caption center col colgroup dd ' +
    'details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 ' +
    'h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav ' +
    'noframes ol optgroup option p param section summary table tbody td tfoot th thead ' +
    'title tr track ul'
  ).split(' '),
);
// Block tags in one CommonMark version and not another, so either condition may apply.
const HTML_VERSIONED_TAGS = new Set(['search', 'source']);

/** The fence a line opens, if any. */
function openedFence(line: string): string | undefined {
  const fence = OPEN_FENCE.exec(line)?.[1];
  // CommonMark 0.31 4.5: the info string of a backtick fence holds no backtick.
  if (fence?.startsWith('`') && line.includes('`', line.indexOf(fence) + fence.length))
    return undefined;
  return fence;
}

/** Whether a line closes the given fence. */
function closesFence(line: string, fence: string): boolean {
  const close = CLOSE_FENCE.exec(line)?.[1];
  return close?.[0] === fence[0] && close.length >= fence.length;
}

/** The column of the first non-blank character, with tab stops of 4. */
function indentOf(line: string): number {
  let column = 0;
  for (const char of line) {
    if (char === ' ') column++;
    else if (char === '\t') column += 4 - (column % 4);
    else break;
  }
  return column;
}

/**
 * CommonMark 0.31 4.1: three or more *, - or _ alone on a line, spaces and tabs between.
 * Callers have already ruled out an indent of 4 or more, which makes the line code.
 */
function isThematicBreak(line: string, chars: string): boolean {
  const marks = line.replaceAll(/[ \t]/g, '');
  return marks.length >= 3 && chars.includes(marks[0]) && [...marks].every((c) => c === marks[0]);
}

/** A GFM table delimiter row, or a line that might be one. */
function mayBeTableDelimiter(line: string): boolean {
  return line.includes('-') && /^[ \t|:-]+$/.test(line);
}

type HtmlStart =
  | { kind: 'block'; endsAtBlank: boolean; end?: (line: string) => boolean; interrupts: true }
  | { kind: 'tag' } // condition 7: starts a block outside a paragraph only
  | { kind: 'unknown' };

/** The HTML block a line starts, if it may start one. */
function htmlStart(line: string): HtmlStart | undefined {
  if (HTML_RAW.test(line))
    return {
      kind: 'block',
      endsAtBlank: false,
      end: (l) => HTML_RAW_END.test(l),
      interrupts: true,
    };
  if (HTML_COMMENT.test(line))
    return { kind: 'block', endsAtBlank: false, end: (l) => l.includes('-->'), interrupts: true };
  if (HTML_UNMODELLED.test(line)) return { kind: 'unknown' };
  const name = HTML_TAG.exec(line)?.[1].toLowerCase();
  if (name !== undefined && HTML_VERSIONED_TAGS.has(name)) return { kind: 'unknown' };
  if (name !== undefined && HTML_BLOCK_TAGS.has(name))
    return { kind: 'block', endsAtBlank: true, interrupts: true };
  return HTML_TAG_LIKE.test(line) ? { kind: 'tag' } : undefined;
}

/** A list item's content column, or undefined when a tab after its marker hides it. */
function listItemOffset(match: RegExpExecArray): number | undefined {
  const [, indent, marker, rest = ''] = match;
  const base = indent.length + marker.length;
  if (BLANK.test(rest)) return base + 1; // an empty item
  if (rest.startsWith('\t') || /^ +\t/.test(rest)) return undefined;
  // Only spaces count: CommonMark 0.31 2.1 whitespace is space and tab, not U+00A0.
  const spaces = rest.search(/[^ ]/); // rest is not blank, so a non-space follows
  // CommonMark 0.31 5.2: five or more spaces start indented code one column after the marker.
  return base + (spaces >= 5 ? 1 : spaces);
}

/** Whether a list marker line, met inside a paragraph, starts a list (CommonMark 0.31 5.3). */
function interruptsParagraph(match: RegExpExecArray): boolean {
  const [, , marker, rest = ''] = match;
  if (BLANK.test(rest)) return false;
  // An ordered list interrupts one only when it starts at 1 (01 and 001 included).
  return !/\d/.test(marker) || Number(marker.slice(0, -1)) === 1;
}

// Inline syntax that may wrap a line in an element: raw HTML and autolinks, emphasis,
// strikethrough, links and images, inline math.
const INLINE_WRAPPER = /[<*_~[$]/;

/**
 * The command lines of one top-level paragraph: those Gitlab::QuickActions::Extractor takes
 * from its source lines, whose exclusions (inline code, HTML) the pattern scan models. GitLab
 * takes the paragraph only when its text has a line starting with /, and 16.7 to 17.x read
 * only its direct text nodes (QuickActionFilter), so a line inside an inline element does not
 * count there. An element holding the start of a line opens before it, so a line is certain
 * when no inline syntax precedes it, and the lines form a paragraph (no link reference
 * definitions).
 */
function* paragraphCommands(lines: string[], doubtful: boolean): Generator<CommandLine> {
  const source = lines.join('\n');
  const firstWrapper = doubtful ? 0 : source.search(INLINE_WRAPPER);
  for (const { start, line } of patternCommands(source))
    yield { line, certain: firstWrapper < 0 || firstWrapper >= start };
}

type MarkdownState =
  | { kind: 'top' }
  | { kind: 'paragraph'; lines: string[]; doubtful: boolean }
  | { kind: 'fence'; fence: string }
  | { kind: 'html'; endsAtBlank: boolean; end?: (line: string) => boolean }
  | { kind: 'quote' }
  | { kind: 'list'; offset: number; afterBlank: boolean };

type Paragraph = Extract<MarkdownState, { kind: 'paragraph' }>;

/**
 * The command lines GitLab 16.7+ may take: lines starting with / and a letter in top-level
 * Markdown paragraphs. Fences, HTML blocks, block quotes, list items, headings and setext
 * headings are followed as CommonMark 0.31 and GFM build them; inside a list or a quote, or
 * after a construct whose extent is not modelled (front matter, >>> quotes, rare HTML
 * blocks, tables), a command line is kept as possible but never certain.
 */
class MarkdownCommands {
  private state: MarkdownState = { kind: 'top' };
  private lost = false;
  readonly found: CommandLine[] = [];

  constructor(lines: string[]) {
    if (lines.length > 0 && opensFrontMatter(lines)) this.lost = true;
    for (const line of lines) this.take(line);
    this.endParagraph();
  }

  private take(line: string): void {
    if (this.lost) {
      if (COMMAND.test(line)) this.found.push({ line, certain: false });
      return;
    }
    const state = this.state;
    switch (state.kind) {
      case 'fence':
        if (closesFence(line, state.fence)) this.state = { kind: 'top' };
        return;
      case 'html':
        if (state.endsAtBlank ? BLANK.test(line) : state.end?.(line)) this.state = { kind: 'top' };
        return;
      case 'quote':
        return this.inQuote(line);
      case 'list':
        return this.inList(line, state);
      default:
        return this.atTop(line);
    }
  }

  /** Give up following the structure: every later command line is only possible. */
  private loseTrack(): void {
    if (this.state.kind === 'paragraph') this.state.doubtful = true;
    this.endParagraph();
    this.lost = true;
  }

  private endParagraph(): void {
    // One push per line: a paragraph may hold more lines than a call takes arguments.
    if (this.state.kind === 'paragraph')
      for (const command of paragraphCommands(this.state.lines, this.state.doubtful))
        this.found.push(command);
    this.state = { kind: 'top' };
  }

  /** A line outside any container: a paragraph line, or the start of another block. */
  private atTop(line: string): void {
    const paragraph = this.state.kind === 'paragraph' ? this.state : undefined;
    if (BLANK.test(line)) return this.endParagraph();
    // Indented code cannot interrupt a paragraph, and a command needs column 0.
    if (indentOf(line) >= 4) {
      paragraph?.lines.push(line);
      return;
    }
    if (this.startsLeafBlock(line, paragraph) || this.startsContainer(line, paragraph)) return;
    if (paragraph) return this.continueParagraph(line, paragraph);
    // A paragraph opened by [ may be link reference or footnote definitions.
    this.state = { kind: 'paragraph', lines: [line], doubtful: /^ {0,3}\[/.test(line) };
  }

  /** Take a >>> quote, fence, heading or thematic break the line starts; false for none. */
  private startsLeafBlock(line: string, paragraph: Paragraph | undefined): boolean {
    if (MULTILINE_QUOTE.test(line)) {
      this.loseTrack();
      return true;
    }
    const fence = openedFence(line);
    if (fence !== undefined) {
      this.endParagraph();
      this.state = { kind: 'fence', fence };
      return true;
    }
    if (paragraph && SETEXT_UNDERLINE.test(line)) {
      // The paragraph is a heading: none of its lines is a command.
      this.state = { kind: 'top' };
      return true;
    }
    if (!ATX_HEADING.test(line) && !isThematicBreak(line, '*-_')) return false;
    this.endParagraph();
    return true;
  }

  /** Take an HTML block, block quote or list item the line starts; false for none. */
  private startsContainer(line: string, paragraph: Paragraph | undefined): boolean {
    const html = htmlStart(line);
    if (html?.kind === 'block') {
      this.endParagraph();
      if (!html.end?.(line))
        this.state = { kind: 'html', endsAtBlank: html.endsAtBlank, end: html.end };
      return true;
    }
    if (html?.kind === 'unknown' || (html?.kind === 'tag' && !paragraph)) {
      this.loseTrack();
      return true;
    }
    if (BLOCK_QUOTE.test(line)) {
      this.endParagraph();
      this.state = { kind: 'quote' };
      return true;
    }
    const marker = LIST_MARKER.exec(line);
    if (!marker || (paragraph && !interruptsParagraph(marker))) return false;
    const offset = listItemOffset(marker);
    if (offset === undefined) {
      this.loseTrack();
      return true;
    }
    this.endParagraph();
    this.state = { kind: 'list', offset, afterBlank: false };
    return true;
  }

  /** A line that starts no block continues the open paragraph. */
  private continueParagraph(line: string, paragraph: Paragraph): void {
    if (mayBeTableDelimiter(line)) return this.loseTrack();
    // A definition line of a description list turns the paragraph into its term.
    if (/^ {0,3}:/.test(line)) paragraph.doubtful = true;
    paragraph.lines.push(line);
  }

  /**
   * Whether a line not indented into the open container ends it rather than continuing it
   * lazily: blocks that interrupt a paragraph never continue one (CommonMark 0.31 5.1).
   */
  private endsContainer(line: string): boolean {
    if (indentOf(line) > 3) return false;
    return (
      openedFence(line) !== undefined ||
      ATX_HEADING.test(line) ||
      htmlStart(line)?.kind === 'block' ||
      isThematicBreak(line, '*_')
    );
  }

  private unmodelledBlock(line: string): boolean {
    return MULTILINE_QUOTE.test(line) || htmlStart(line)?.kind === 'unknown';
  }

  /** A line after block quote lines: a blank line ends the quote. */
  private inQuote(line: string): void {
    if (BLANK.test(line)) {
      this.state = { kind: 'top' };
      return;
    }
    if (BLOCK_QUOTE.test(line) && !MULTILINE_QUOTE.test(line)) return;
    if (this.unmodelledBlock(line)) return this.loseTrack();
    if (this.endsContainer(line)) {
      this.state = { kind: 'top' };
      return this.atTop(line);
    }
    // A lazy continuation of the quoted paragraph, or a paragraph after it.
    if (COMMAND.test(line)) this.found.push({ line, certain: false });
  }

  /** A line after list item lines: only indentation keeps it in the item. */
  private inList(line: string, list: { offset: number; afterBlank: boolean }): void {
    if (BLANK.test(line)) {
      list.afterBlank = true;
      return;
    }
    const indent = indentOf(line);
    if (indent >= list.offset) {
      list.afterBlank = false;
      return;
    }
    // After a blank line nothing continues lazily, so a shallower line ends the list.
    if (list.afterBlank || this.endsContainer(line) || BLOCK_QUOTE.test(line)) {
      if (this.unmodelledBlock(line)) return this.loseTrack();
      this.state = { kind: 'top' };
      return this.atTop(line);
    }
    if (this.unmodelledBlock(line)) return this.loseTrack();
    const marker = LIST_MARKER.exec(line);
    if (marker) {
      // Another item, or text continuing the item's paragraph lazily. The smaller column is
      // kept: a line wrongly taken as still inside only stays uncertain, while one wrongly
      // taken as outside would be read as top level.
      const offset = listItemOffset(marker);
      if (offset === undefined) return this.loseTrack();
      list.offset = Math.min(list.offset, offset);
      return;
    }
    // A lazy continuation of the item's paragraph, or a paragraph after the list.
    if (COMMAND.test(line)) this.found.push({ line, certain: false });
  }
}

/** indexOf for searches whose start never decreases, so each character is passed once. */
function forwardIndex(text: string, char: string): (from: number) => number {
  let found = text.indexOf(char);
  return (from) => {
    if (found >= 0 && found < from) found = text.indexOf(char, from);
    return found;
  };
}

/** The first value at least `min` in an ascending list, or -1. */
function firstAtLeast(sorted: number[], min: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < min) low = mid + 1;
    else high = mid;
  }
  return low < sorted.length ? low : -1;
}

/** The closers of the pattern scan's skips, as ascending text positions. */
interface PatternClosers {
  fenceLines: number[]; // starts of the lines that are exactly ```
  quoteLines: number[]; // starts of the lines that are exactly >>>
  tagCloseAt: number[]; // LFs followed by a closing tag that ends its line
  tagCloseEnd: number[]; // the end of each of those tags
}

function patternClosers(body: string): PatternClosers {
  const closers: PatternClosers = {
    fenceLines: [],
    quoteLines: [],
    tagCloseAt: [],
    tagCloseEnd: [],
  };
  const nextGt = forwardIndex(body, '>');
  for (let lf = body.indexOf('\n'); lf >= 0;) {
    const start = lf + 1;
    const next = body.indexOf('\n', start);
    const line = body.slice(start, next < 0 ? body.length : next);
    if (line === '```') closers.fenceLines.push(start);
    else if (line === '>>>') closers.quoteLines.push(start);
    const gt = line.startsWith('</') ? nextGt(start + 2) : -1;
    if (gt > start + 2 && (gt + 1 === body.length || body[gt + 1] === '\n')) {
      closers.tagCloseAt.push(lf);
      closers.tagCloseEnd.push(gt + 1);
    }
    lf = next;
  }
  return closers;
}

/** The end of a ``` or >>> block opened at `opener`, or -1. */
function blockEnd(lines: number[], opener: number): number {
  const found = firstAtLeast(lines, opener + 5); // a non-empty body, then LF before the closer
  return found < 0 ? -1 : lines[found] + 3;
}

/**
 * Where the skip matching at `p` ends, or -1 when none matches there. `openGt` must be
 * called with positions that never decrease.
 */
function patternSkipEnd(
  body: string,
  p: number,
  closers: PatternClosers,
  openGt: (from: number) => number,
): number {
  const lineStart = p === 0 || body[p - 1] === '\n';
  const fenceEnd = lineStart && body.startsWith('```', p) ? blockEnd(closers.fenceLines, p) : -1;
  if (fenceEnd >= 0) return fenceEnd;
  const codeEnd = body[p] === '`' ? body.indexOf('`', p + 2) : -1;
  if (codeEnd >= 0) return codeEnd + 1;
  if (!lineStart) return -1;
  if (body[p] === '<') {
    const gt = openGt(p + 1);
    const found =
      gt > p + 1 && body[gt + 1] === '\n' ? firstAtLeast(closers.tagCloseAt, gt + 3) : -1;
    return found < 0 ? -1 : closers.tagCloseEnd[found];
  }
  return body.startsWith('>>>', p) ? blockEnd(closers.quoteLines, p) : -1;
}

/**
 * The scan of Gitlab::QuickActions::Extractor before 16.7, one Ruby pattern applied left to
 * right: at each point a closed ``` block (`^```.+?\n```$`), inline code (`` `.+?` ``, across
 * lines too), an HTML block (`^<[^>]+?>\n.+?\n<\/[^>]+?>$`) or a >>> quote
 * (`^>>>.+?\n>>>$`) is skipped, and a line starting with / and a letter anywhere else is a
 * command. Ruby's ^ and $ break lines only at LF. The closers of each skip are collected
 * once, so an opener without one costs a lookup instead of a scan of the rest of the text.
 */
function* patternQuickActionLines(body: string): Generator<string> {
  for (const { line } of patternCommands(body)) yield line;
}

/** The pattern scan's command lines with the position each starts at. */
function* patternCommands(body: string): Generator<{ start: number; line: string }> {
  const closers = patternClosers(body);
  const openGt = forwardIndex(body, '>');
  for (let p = 0; p < body.length;) {
    const skipEnd = patternSkipEnd(body, p, closers, openGt);
    if (skipEnd >= 0) {
      p = skipEnd;
    } else if ((p === 0 || body[p - 1] === '\n') && COMMAND.test(body.slice(p, p + 2))) {
      const start = p;
      const end = body.indexOf('\n', start);
      p = end < 0 ? body.length : end;
      yield { start, line: body.slice(start, p) };
    } else {
      p++;
    }
  }
}

/** Every command line GitLab may take under one syntax, with its certainty. */
function* commandLines(body: string, syntax: QuickActionSyntax): Generator<CommandLine> {
  // Both extractors start with content.delete!("\r"), so a CR joins the text around it.
  const text = body.replaceAll('\r', '');
  if (syntax === 'markdown') yield* new MarkdownCommands(text.split('\n')).found;
  // The pattern scan is GitLab's own pattern, so what it finds is certain.
  else for (const line of patternQuickActionLines(text)) yield { line, certain: true };
}

/** The syntaxes the instance may use; both when its version is unknown. */
export function instanceQuickActionSyntaxes(): QuickActionSyntax[] {
  const version = currentInstance()?.version;
  if (!version || version === 'unknown') return ['markdown', 'patterns'];
  return [parseVersion(version) >= parseVersion('16.7') ? 'markdown' : 'patterns'];
}

/**
 * The first line GitLab would run as a quick action under any of the syntaxes: a line
 * starting with / and a letter where that syntax looks for commands. Unsure cases count as
 * commands, so a note is refused rather than acted on.
 */
export function quickActionLine(body: string, syntaxes: QuickActionSyntax[]): string | undefined {
  const first = quickActionLines(body, syntaxes).next();
  return first.done ? undefined : first.value;
}

/** Every line GitLab may run as a quick action under any of the syntaxes, in text order per syntax. */
export function* quickActionLines(body: string, syntaxes: QuickActionSyntax[]): Generator<string> {
  for (const syntax of syntaxes) for (const { line } of commandLines(body, syntax)) yield line;
}

/** The lines GitLab surely takes as quick actions under one syntax; unsure cases are left out. */
export function* certainQuickActionLines(
  body: string,
  syntax: QuickActionSyntax,
): Generator<string> {
  for (const { line, certain } of commandLines(body, syntax)) if (certain) yield line;
}
