import { spawnSync } from "node:child_process";

const BIN = process.env.HERDR_BIN_PATH || "herdr";

/**
 * herdr's CLI prints the raw JSON response on stdout for success, and the JSON
 * error response on stderr with exit 1 (src/cli.rs:720).
 */
function describeError(stderr, status) {
  const text = (stderr || "").trim();
  if (text !== "") {
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) return parsed.error.message;
    } catch {
      // not JSON; fall through to the raw first line
    }
    return text.split(/\r?\n/)[0];
  }
  return `herdr exited with status ${status}`;
}

/**
 * Invoke the herdr CLI and parse its JSON response.
 *
 * @returns {{ok: true, result: object|null} | {ok: false, error: string}}
 */
export function call(args) {
  const proc = spawnSync(BIN, args, { encoding: "utf8" });

  if (proc.error) {
    return { ok: false, error: `${BIN}: ${proc.error.message}` };
  }
  if (proc.status !== 0) {
    return { ok: false, error: describeError(proc.stderr, proc.status) };
  }

  const stdout = (proc.stdout || "").trim();
  if (stdout === "") return { ok: true, result: null };

  try {
    return { ok: true, result: JSON.parse(stdout).result ?? null };
  } catch (err) {
    return { ok: false, error: `could not parse herdr output: ${err.message}` };
  }
}

/**
 * Invoke the herdr CLI for a command that prints plain text rather than JSON.
 *
 * `pane read` and `agent read` write UTF-8 terminal text straight to stdout
 * (cli-reference.mdx:201) — they are the exception to the JSON response format
 * every other command uses.
 *
 * @returns {{ok: true, text: string} | {ok: false, error: string}}
 */
export function callText(args) {
  const proc = spawnSync(BIN, args, { encoding: "utf8" });

  if (proc.error) {
    return { ok: false, error: `${BIN}: ${proc.error.message}` };
  }
  if (proc.status !== 0) {
    return { ok: false, error: describeError(proc.stderr, proc.status) };
  }
  return { ok: true, text: proc.stdout ?? "" };
}

/** Fire-and-forget notification. Never fails the caller. */
export function notify(title, body) {
  const args = ["notification", "show", title];
  if (body) args.push("--body", body);
  spawnSync(BIN, args, { encoding: "utf8" });
}

/** Report a failure to the user and exit non-zero. */
export function fail(message) {
  notify("tuple", message);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

/** Parse HERDR_PLUGIN_CONTEXT_JSON. Never throws. */
export function context() {
  try {
    return JSON.parse(process.env.HERDR_PLUGIN_CONTEXT_JSON || "{}");
  } catch {
    return {};
  }
}

/** The pane this action was invoked from. */
export function sourcePaneId(ctx) {
  return ctx.focused_pane_id || process.env.HERDR_PANE_ID || null;
}

/** All panes in the given tab. */
export function panesInTab(tabId) {
  const res = call(["pane", "list"]);
  if (!res.ok) return res;
  const panes = (res.result?.panes || []).filter((pane) => pane.tab_id === tabId);
  return { ok: true, panes };
}
