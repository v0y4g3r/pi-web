// The OSC alternative (ESC ] … BEL/ST) comes first on purpose: the one-character
// alternative below already matches ESC ] ("]" is in \\-_ ), which left the rest
// of a hyperlink ("8;;https://…") in the text once.
const ANSI_ESCAPE_RE = /\x1B(?:\][^\x07\x1B]*(?:\x07|\x1B\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g;
const ANSI_ESCAPE_AT_START_RE = /^\x1B(?:\][^\x07\x1B]*(?:\x07|\x1B\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/;
// pi-tui's zero-width APC markers: CURSOR_MARKER `\x1B_pi:c\x07` and the fake cursor's
// FAKE_CURSOR_START / FAKE_CURSOR_END (`\x1B_pi:fc\x07`, `\x1B_pi:/fc\x07`). pi's TUI turns the fake
// cursor into reverse video, which ansi_up does not draw, so all of them are dropped. A marker never
// spans a line: an unterminated one must not swallow the text up to a later BEL.
export const TUI_CURSOR_MARKER_RE = /\x1B_pi:[^\x07\x1B\n]*(?:\x07|\x1B\\)/g;

export function stripAnsi(text: string): string {
  // Called on whole streamed replies: text with no ESC skips both scans.
  if (!text.includes("\x1B")) return text;
  return text.replace(TUI_CURSOR_MARKER_RE, "").replace(ANSI_ESCAPE_RE, "");
}

/** One run of an extension's ANSI text: plain (possibly colored) text, or a link. */
export type AnsiHyperlinkSegment =
  | { kind: "text"; text: string }
  | { kind: "link"; url: string; label: string };

const OSC8_INTRO = "\u001b]8;";
const HYPERLINK_URL_RE = /^https?:\/\//i;

/** The end of an OSC 8 payload: BEL, or ESC \\. */
function oscTerminatorAt(text: string, from: number): { start: number; end: number } | null {
  for (let index = from; index < text.length; index++) {
    if (text[index] === "\u0007") return { start: index, end: index + 1 };
    if (text[index] === "\u001b" && text[index + 1] === "\\") return { start: index, end: index + 2 };
  }
  return null;
}

interface Osc8Link {
  /** Empty for a closing marker (ESC]8;; ST/BEL). */
  url: string;
  /** Where the link's text starts (just past the opening marker). */
  labelStart: number;
  /** Where the closing marker starts, or null when the sequence never closes. */
  closeStart: number | null;
  /** Just past the closing marker (or the end of the text). */
  closeEnd: number;
}

function readOsc8Link(text: string, open: number): Osc8Link {
  const paramsEnd = text.indexOf(";", open + OSC8_INTRO.length);
  const urlStart = paramsEnd === -1 ? open + OSC8_INTRO.length : paramsEnd + 1;
  const terminator = oscTerminatorAt(text, urlStart);
  if (!terminator) {
    return { url: "", labelStart: text.length, closeStart: null, closeEnd: text.length };
  }
  const url = text.slice(urlStart, terminator.start);
  if (url === "") {
    return { url, labelStart: terminator.end, closeStart: open, closeEnd: terminator.end };
  }
  // The label runs to the next OSC 8 whose URL is empty: the closing marker.
  let cursor = terminator.end;
  while (cursor < text.length) {
    const next = text.indexOf(OSC8_INTRO, cursor);
    if (next === -1) break;
    const candidate = readOsc8Link(text, next);
    if (candidate.url === "") {
      return { url, labelStart: terminator.end, closeStart: candidate.closeStart, closeEnd: candidate.closeEnd };
    }
    cursor = next + OSC8_INTRO.length;
  }
  return { url, labelStart: terminator.end, closeStart: null, closeEnd: text.length };
}

/**
 * Splits OSC 8 hyperlinks out of extension ANSI text (a status, widget or
 * custom panel), in any script.
 *
 * `ansi_up` 6 accepts only printable ASCII in a link's label (its regex is
 * `[\x20-\x7e]+`), so a label such as `⑂ repo#12` (pi-pr-status) missed the
 * match and its escape bytes showed up as text. Links keep only http(s) URLs,
 * the schemes `ansi_up` allows; another URL keeps its label as plain text. An
 * unclosed sequence keeps its label too, so no escape byte ever renders.
 */
export function splitAnsiHyperlinks(text: string): AnsiHyperlinkSegment[] {
  const segments: AnsiHyperlinkSegment[] = [];
  let plainStart = 0;
  let cursor = 0;

  const pushPlain = (end: number) => {
    if (end > plainStart) segments.push({ kind: "text", text: text.slice(plainStart, end) });
  };

  while (cursor < text.length) {
    const open = text.indexOf(OSC8_INTRO, cursor);
    if (open === -1) break;
    const link = readOsc8Link(text, open);
    if (link.url === "") {
      // A closing marker with nothing open, or a broken sequence: drop it.
      pushPlain(open);
      plainStart = link.closeEnd;
      cursor = link.closeEnd;
      continue;
    }
    pushPlain(open);
    const label = text.slice(link.labelStart, link.closeStart ?? text.length);
    if (HYPERLINK_URL_RE.test(link.url)) segments.push({ kind: "link", url: link.url, label });
    else segments.push({ kind: "text", text: label });
    plainStart = cursor = link.closeEnd;
  }
  pushPlain(text.length);
  return segments;
}

const SGR_AT_START_RE = /^\x1B\[([0-9;:]*)m/;

/** Whether an SGR sequence's parameters leave a background colour on, given whether one was. */
function backgroundAfterSgr(params: string, background: boolean): boolean {
  const codes = params.split(/[;:]/).map((code) => (code === "" ? 0 : Number(code)));
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0 || code === 49) background = false;
    else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) background = true;
    else if (code === 38 || code === 48 || code === 58) {
      // An extended colour: `5;n` or `2;r;g;b` are its arguments, not codes of their own.
      if (code === 48) background = true;
      i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0;
    }
  }
  return background;
}

/**
 * Whether a terminal line shows nothing: no character but whitespace, and no whitespace on a
 * background colour either (a component draws a bar or a rule as coloured spaces).
 */
export function isBlankAnsiLine(line: string): boolean {
  if (!line.includes("\x1B")) return line.trim() === "";
  const text = line.replace(TUI_CURSOR_MARKER_RE, "");
  let background = false;
  let i = 0;
  while (i < text.length) {
    if (text.charCodeAt(i) === 0x1b) {
      const rest = text.slice(i);
      const sgr = rest.match(SGR_AT_START_RE);
      if (sgr) {
        background = backgroundAfterSgr(sgr[1], background);
        i += sgr[0].length;
        continue;
      }
      const escape = rest.match(ANSI_ESCAPE_AT_START_RE);
      if (escape) {
        i += escape[0].length;
        continue;
      }
    }
    if (background || text[i].trim() !== "") return false;
    i += 1;
  }
  return true;
}

function visibleCharPositions(text: string): Array<{ start: number; end: number; char: string }> {
  const positions: Array<{ start: number; end: number; char: string }> = [];
  let i = 0;
  while (i < text.length) {
    if (text.charCodeAt(i) === 0x1b) {
      const match = text.slice(i).match(ANSI_ESCAPE_AT_START_RE);
      if (match) {
        i += match[0].length;
        continue;
      }
    }
    const codePoint = text.codePointAt(i);
    if (codePoint === undefined) break;
    const char = String.fromCodePoint(codePoint);
    positions.push({ start: i, end: i + char.length, char });
    i += char.length;
  }
  return positions;
}

function removeVisibleCharAt(text: string, index: number): string {
  const positions = visibleCharPositions(text);
  const pos = positions[index];
  if (!pos) return text;
  return text.slice(0, pos.start) + text.slice(pos.end);
}

function firstVisibleChar(text: string): string | undefined {
  return visibleCharPositions(text)[0]?.char;
}

function lastNonSpaceVisibleCharIndex(text: string): number {
  const positions = visibleCharPositions(text);
  for (let i = positions.length - 1; i >= 0; i--) {
    if (positions[i].char.trim() !== "") return i;
  }
  return -1;
}

function trimEndVisibleSpaces(text: string): string {
  let next = text;
  while (true) {
    const positions = visibleCharPositions(next);
    const last = positions[positions.length - 1];
    if (!last || last.char.trim() !== "") return next;
    next = next.slice(0, last.start) + next.slice(last.end);
  }
}

export function normalizeCustomPanelLines(lines: string[]): string[] {
  const horizontalFrameLine = /^[┌├└╭╰][─┬┴┼]+[┐┤┘╮╯]$/;
  const normalized: string[] = [];

  for (const rawLine of lines) {
    const lineWithoutCursor = rawLine.replace(TUI_CURSOR_MARKER_RE, "");
    const plain = stripAnsi(lineWithoutCursor).trimEnd();
    if (horizontalFrameLine.test(plain)) continue;

    let line = lineWithoutCursor;
    const first = firstVisibleChar(line);
    if (first === "│" || first === "┃") {
      line = removeVisibleCharAt(line, 0);
      if (firstVisibleChar(line) === " ") line = removeVisibleCharAt(line, 0);
    }

    const rightBorderIndex = lastNonSpaceVisibleCharIndex(line);
    const rightBorder = rightBorderIndex >= 0 ? visibleCharPositions(line)[rightBorderIndex]?.char : undefined;
    if (rightBorder === "│" || rightBorder === "┃") {
      line = removeVisibleCharAt(line, rightBorderIndex);
    }

    normalized.push(trimEndVisibleSpaces(line));
  }

  while (normalized.length > 0 && stripAnsi(normalized[0]).trim() === "") normalized.shift();
  while (normalized.length > 0 && stripAnsi(normalized[normalized.length - 1]).trim() === "") normalized.pop();
  return normalized.length ? normalized : lines.map((line) => line.replace(TUI_CURSOR_MARKER_RE, ""));
}
