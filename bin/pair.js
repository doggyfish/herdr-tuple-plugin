import { loadConfig } from "../lib/config.js";
import { call, context, fail, notify, panesInTab, sourcePaneId } from "../lib/herdr.js";

const ctx = context();
const { settings, warnings } = loadConfig(process.env.HERDR_PLUGIN_CONFIG_DIR);
for (const warning of warnings) notify("tuple: config", warning);

const partners = settings.pair.partners;

const source = sourcePaneId(ctx);
if (!source) fail("pair: could not determine the current pane");

// The focused pane must already host one half of the pair.
const current = ctx.focused_pane_agent;
if (!current) {
  fail(`pair needs an agent pane — start ${partners[0]} or ${partners[1]} first`);
}

if (!partners.includes(current)) {
  fail(`pair: focused pane runs ${current}, which is not in the configured pair [${partners.join(", ")}]`);
}
const partner = partners.find((kind) => kind !== current);

// v1 adds exactly one partner pane.
if (!ctx.tab_id) fail("pair: could not determine the current tab");
const tabPanes = panesInTab(ctx.tab_id);
if (!tabPanes.ok) fail(tabPanes.error);
if (tabPanes.panes.length >= 2) fail("tab already paired");

// Claim a unique agent name. Nothing depends on it; agent start just requires one.
const agents = call(["agent", "list"]);
if (!agents.ok) fail(agents.error);
const taken = new Set((agents.result?.agents || []).map((a) => a.name).filter(Boolean));

let name = partner;
for (let n = 2; taken.has(name); n += 1) name = `${partner}${n}`;

// Topology first: agent start requires an idle interactive shell.
const split = call([
  "pane", "split",
  "--pane", source,
  "--direction", "right",
  "--ratio", "0.5",
]);
if (!split.ok) fail(split.error);

const newPane = split.result?.pane?.pane_id;
if (!newPane) fail("pair: split did not return a pane id");

const started = call(["agent", "start", name, "--kind", partner, "--pane", newPane]);
if (!started.ok) fail(`pair: split succeeded but ${partner} did not start — ${started.error}`);

notify("tuple", `paired ${current} with ${partner} (${newPane})`);
