import { loadConfig } from "../lib/config.js";
import { choosePayload, renderHeader, stripChrome, truncateTail } from "../lib/payload.js";
import { call, callText, context, fail, notify, panesInTab, sourcePaneId } from "../lib/herdr.js";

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

// 3. Build the payload: selection wins, terminal read is the fallback.
let fallbackText = "";
const selectionIsBlank = !ctx.selected_text || ctx.selected_text.trim() === "";
if (selectionIsBlank) {
  const read = callText([
    "agent", "read", source,
    "--source", settings.fallbackSource,
    "--lines", String(settings.fallbackLines),
  ]);
  if (!read.ok) fail(read.error);
  fallbackText = read.text;
}

const chosen = choosePayload(ctx.selected_text, fallbackText);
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
