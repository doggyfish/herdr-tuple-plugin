import { loadConfig } from "../lib/config.js";
import { choosePayload, renderHeader, stripChrome, truncateTail } from "../lib/payload.js";
import { call, callText, context, fail, notify, panesInTab, sourcePaneId } from "../lib/herdr.js";
import { readClipboard } from "../lib/clipboard.js";

const direction = process.argv[2];
if (direction !== "left" && direction !== "right") {
  fail(`push: expected direction "left" or "right", got ${JSON.stringify(direction)}`);
}

const ctx = context();
const { settings, warnings } = loadConfig(process.env.HERDR_PLUGIN_CONFIG_DIR);
for (const warning of warnings) notify("tuple: config", warning);

const source = sourcePaneId(ctx);
if (!source) fail("push: could not determine the source pane");

// 1. Resolve the target by direction — never by agent name.
const neighbor = call(["pane", "neighbor", "--direction", direction, "--pane", source]);
if (!neighbor.ok) fail(neighbor.error);

const target = neighbor.result?.neighbor?.neighbor_pane_id;
if (!target) fail(`no pane to the ${direction}`);

// 2. Confirm the target hosts an agent, and learn its kind for the header.
const tabPanes = panesInTab(ctx.tab_id);
if (!tabPanes.ok) fail(tabPanes.error);

const targetPane = tabPanes.panes.find((pane) => pane.pane_id === target);
const targetAgent = targetPane?.agent;
if (!targetAgent) fail(`pane ${target} has no agent`);

// herdr detects agents from screen content, so `agent` can linger for a few
// seconds after one exits. Delivering into that window types the payload into
// whatever shell took the pane back, and the trailing Enter runs it. Refuse
// unless the agent is in a confirmed live state.
if (targetPane.agent_status === "unknown") {
  fail(`pane ${target} agent state is unknown — refusing to send`);
}

// 3. Build the payload, in priority order, stopping at the first hit.
//
// herdr's own selection is almost always absent by the time a keybinding runs:
// drag-select copies to the clipboard and then clears the selection, so the
// clipboard is where a mouse selection actually survives.
const candidates = [{ source: "selection", text: ctx.selected_text }];

const haveSelection = typeof ctx.selected_text === "string" && ctx.selected_text.trim() !== "";

if (!haveSelection && settings.useClipboard) {
  candidates.push({ source: "clipboard", text: readClipboard() ?? "" });
}

const haveClipboard = candidates.some((c) => c.source === "clipboard" && c.text.trim() !== "");

if (!haveSelection && !haveClipboard) {
  const read = callText([
    "agent", "read", source,
    "--source", settings.fallbackSource,
    "--lines", String(settings.fallbackLines),
  ]);
  if (!read.ok) fail(read.error);
  candidates.push({ source: "fallback", text: read.text });
}

const chosen = choosePayload(candidates);

// Visible via `herdr plugin log list --plugin local.tuple`.
process.stderr.write(
  `[tuple] selection=${haveSelection ? "yes" : "absent"} clipboard=${
    settings.useClipboard ? (haveClipboard ? "hit" : "empty") : "off"
  } path=${chosen.source} payload=${chosen.text.length} chars\n`,
);
const cleaned = stripChrome(chosen.text);
if (cleaned === "") fail("nothing to send");

// 4. Cap and wrap.
const capped = truncateTail(cleaned, settings.maxChars);
const sourceAgent = ctx.focused_pane_agent || `pane ${source}`;
const text = renderHeader(settings.header, {
  payload: capped.text,
  sourceAgent,
  targetAgent,
  direction,
});

// 5. Deliver. No --wait, and focus does not move.
const prompt = call(["agent", "prompt", target, text]);
if (!prompt.ok) fail(prompt.error);

if (settings.notify) {
  const size = `${capped.text.length} chars`;
  const detail = capped.truncated ? `${size}, ${capped.dropped} dropped` : size;
  notify("tuple", `sent ${detail} (${chosen.source}) → ${targetAgent}`);
}
