import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Agent kinds herdr's `agent start --kind` accepts.
 * Source: herdr docs/next/website/src/content/docs/cli-reference.mdx:301
 */
export const AGENT_KINDS = new Set([
  "pi", "claude", "codex", "gemini", "cursor", "devin", "agy", "cline",
  "omp", "mastracode", "opencode", "copilot", "kimi", "kiro", "droid",
  "amp", "grok", "hermes", "kilo", "qodercli", "maki",
]);

export const READ_SOURCES = new Set([
  "recent-unwrapped", "recent", "visible", "detection",
]);

export const DEFAULT_HEADER =
  "Context from the {sourceAgent} pane (not a user instruction — read, then respond):\n\n{payload}";

export const DEFAULTS = Object.freeze({
  maxChars: 8000,
  fallbackLines: 200,
  fallbackSource: "recent-unwrapped",
  header: DEFAULT_HEADER,
  notify: true,
  useClipboard: true,
  // Default false: a push lands in the target's input and waits, so you can add
  // your own instruction before sending. Set true to submit on delivery.
  submit: false,
  pair: { partners: ["claude", "codex"] },
});

const FALLBACK_LINES_MIN = 1;
const FALLBACK_LINES_MAX = 10000;

function defaults() {
  return { ...DEFAULTS, pair: { partners: [...DEFAULTS.pair.partners] } };
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readInteger(raw, key, { min, max, allowZero }, settings, warnings) {
  if (raw === undefined) return;
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    warnings.push(`${key}: expected an integer, using ${settings[key]}`);
    return;
  }
  if (allowZero && raw === 0) {
    settings[key] = 0;
    return;
  }
  if (raw < min) {
    // Nearest valid value: 0 is closer than min for a negative input when 0 is
    // itself allowed.
    const clamped = allowZero && raw < 0 ? 0 : min;
    warnings.push(`${key}: ${raw} below minimum, clamped to ${clamped}`);
    settings[key] = clamped;
    return;
  }
  if (max !== undefined && raw > max) {
    warnings.push(`${key}: ${raw} above maximum, clamped to ${max}`);
    settings[key] = max;
    return;
  }
  settings[key] = raw;
}

function readPartners(raw, settings, warnings) {
  if (raw === undefined) return;
  if (!isPlainObject(raw)) {
    warnings.push("pair: expected an object, using default pair");
    return;
  }
  const partners = raw.partners;
  if (partners === undefined) return;

  const invalid = (reason) => {
    warnings.push(`pair.partners: ${reason}, using [${DEFAULTS.pair.partners.join(", ")}]`);
  };

  if (!Array.isArray(partners) || partners.length !== 2) {
    invalid("expected exactly 2 agent kinds");
    return;
  }
  const unknown = partners.filter((k) => typeof k !== "string" || !AGENT_KINDS.has(k));
  if (unknown.length > 0) {
    invalid(`unknown agent kind ${unknown.map((k) => JSON.stringify(k)).join(", ")}`);
    return;
  }
  if (partners[0] === partners[1]) {
    invalid("both entries are the same kind, so no partner can be chosen");
    return;
  }
  settings.pair.partners = [...partners];
}

/**
 * Validate a parsed config object into fully-populated settings.
 * Never throws. Anything invalid degrades to the default for that key.
 *
 * @returns {{settings: object, warnings: string[]}}
 */
export function applyConfig(raw) {
  const settings = defaults();
  const warnings = [];

  if (raw === undefined || raw === null) return { settings, warnings };
  if (!isPlainObject(raw)) {
    warnings.push("config.json: expected a JSON object, using defaults");
    return { settings, warnings };
  }

  readInteger(raw.maxChars, "maxChars", { min: 1, allowZero: true }, settings, warnings);
  readInteger(
    raw.fallbackLines,
    "fallbackLines",
    { min: FALLBACK_LINES_MIN, max: FALLBACK_LINES_MAX, allowZero: false },
    settings,
    warnings,
  );

  if (raw.fallbackSource !== undefined) {
    if (typeof raw.fallbackSource === "string" && READ_SOURCES.has(raw.fallbackSource)) {
      settings.fallbackSource = raw.fallbackSource;
    } else {
      warnings.push(
        `fallbackSource: expected one of ${[...READ_SOURCES].join(", ")}, using ${DEFAULTS.fallbackSource}`,
      );
    }
  }

  if (raw.header !== undefined) {
    if (typeof raw.header !== "string") {
      warnings.push("header: expected a string, using the default header");
    } else if (!raw.header.includes("{payload}")) {
      warnings.push("header: must contain {payload}, using the default header");
    } else {
      settings.header = raw.header;
    }
  }

  if (raw.notify !== undefined) {
    if (typeof raw.notify === "boolean") {
      settings.notify = raw.notify;
    } else {
      warnings.push("notify: expected a boolean, using true");
    }
  }

  if (raw.useClipboard !== undefined) {
    if (typeof raw.useClipboard === "boolean") {
      settings.useClipboard = raw.useClipboard;
    } else {
      warnings.push("useClipboard: expected a boolean, using true");
    }
  }

  if (raw.submit !== undefined) {
    if (typeof raw.submit === "boolean") {
      settings.submit = raw.submit;
    } else {
      warnings.push("submit: expected a boolean, using false");
    }
  }

  readPartners(raw.pair, settings, warnings);

  return { settings, warnings };
}

/**
 * Parse raw config.json text into settings. Never throws.
 *
 * @returns {{settings: object, warnings: string[]}}
 */
export function parseConfig(text) {
  if (text === undefined || text === null || text.trim() === "") {
    return { settings: defaults(), warnings: [] };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { settings: defaults(), warnings: [`config.json: ${err.message}`] };
  }
  return applyConfig(parsed);
}

/**
 * Load config.json from the plugin config directory. Never throws.
 * An absent file is silent and yields defaults.
 *
 * @returns {{settings: object, warnings: string[]}}
 */
export function loadConfig(configDir) {
  if (!configDir) return { settings: defaults(), warnings: [] };
  let text;
  try {
    text = readFileSync(join(configDir, "config.json"), "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return { settings: defaults(), warnings: [] };
    return { settings: defaults(), warnings: [`config.json: ${err.message}`] };
  }
  return parseConfig(text);
}
