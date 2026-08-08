/**
 * Pure text transforms for transfer payloads. No I/O.
 */

/**
 * Terminal chrome that agent TUIs draw around their content:
 *   U+2500-U+257F  box drawing
 *   U+2580-U+259F  block elements
 *   U+2800-U+28FF  braille (spinner frames)
 */
const CHROME_CLASS = "[\\u2500-\\u257F\\u2580-\\u259F\\u2800-\\u28FF]";

const CHROME = new RegExp(CHROME_CLASS, "g");
const ZERO_WIDTH = new RegExp("[\\u200B-\\u200D\\uFEFF]", "g");
const LEADING_CHROME = new RegExp(`^(?:${CHROME_CLASS}|[ \\t])*${CHROME_CLASS}[ \\t]?`);
const TRAILING_CHROME = new RegExp(`[ \\t]*(?:${CHROME_CLASS}|[ \\t])*${CHROME_CLASS}[ \\t]*$`);

/**
 * Strip TUI chrome and normalize whitespace.
 *
 * This is a best-effort cleanup of rendered terminal rows, not a parser. It
 * cannot distinguish an agent's prose from its own status line, so callers
 * should treat the output as "roughly the last screenful" rather than "the
 * agent's last answer".
 */
export function stripChrome(text) {
  if (typeof text !== "string" || text === "") return "";

  const lines = text
    .replace(ZERO_WIDTH, "")
    .split(/\r?\n/)
    .map((line) =>
      line
        // A left border, plus the single space that usually pads it. Requires at
        // least one chrome character, so genuine code indentation is untouched.
        .replace(LEADING_CHROME, "")
        // A right border and any whitespace running up to it.
        .replace(TRAILING_CHROME, "")
        // Anything left is interior; a space keeps words apart.
        .replace(CHROME, " ")
        .replace(/\s+$/, ""),
    );

  const collapsed = [];
  for (const line of lines) {
    const blank = line.trim() === "";
    if (blank && collapsed.length > 0 && collapsed[collapsed.length - 1].trim() === "") {
      continue;
    }
    collapsed.push(blank ? "" : line);
  }

  while (collapsed.length > 0 && collapsed[0] === "") collapsed.shift();
  while (collapsed.length > 0 && collapsed[collapsed.length - 1] === "") collapsed.pop();

  return collapsed.join("\n");
}

/**
 * Truncate to maxChars keeping the tail — the most recent text is the most
 * relevant. The marker is not counted against the cap, so a full maxChars of
 * real content always survives.
 *
 * maxChars of 0 disables the cap entirely.
 *
 * @returns {{text: string, truncated: boolean, dropped: number}}
 */
export function truncateTail(text, maxChars) {
  const input = typeof text === "string" ? text : "";
  if (maxChars === 0 || input.length <= maxChars) {
    return { text: input, truncated: false, dropped: 0 };
  }
  const dropped = input.length - maxChars;
  const tail = input.slice(dropped);
  return {
    text: `[…truncated ${dropped} chars…]\n${tail}`,
    truncated: true,
    dropped,
  };
}

const PLACEHOLDERS = ["sourceAgent", "targetAgent", "direction"];

/**
 * Render the header template. Unknown placeholders are left as literal text.
 *
 * {payload} is substituted last so that a payload containing something like
 * "{sourceAgent}" is not itself rewritten.
 */
export function renderHeader(template, vars) {
  let out = String(template);
  for (const key of PLACEHOLDERS) {
    const value = vars[key];
    if (value === undefined || value === null) continue;
    out = out.split(`{${key}}`).join(String(value));
  }
  return out.split("{payload}").join(String(vars.payload ?? ""));
}

/**
 * Pick the first candidate with non-blank text.
 *
 * Callers pass them in priority order: herdr's own selection, then the
 * clipboard, then the terminal read. Returns the last candidate's source when
 * every one is blank, so the caller can still report where it looked.
 *
 * @param {Array<{source: string, text: string|undefined}>} candidates
 * @returns {{text: string, source: string}}
 */
export function choosePayload(candidates) {
  for (const candidate of candidates) {
    const text = candidate?.text;
    if (typeof text === "string" && text.trim() !== "") {
      return { text, source: candidate.source };
    }
  }
  return { text: "", source: candidates[candidates.length - 1]?.source ?? "fallback" };
}
