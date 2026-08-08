# Herdr Tuple Plugin — Design

**Date:** 2026-08-08
**Status:** Approved, ready for planning
**Plugin id:** `doggyfish.tuple`

## Problem

Running Claude Code and Codex on the same codebase means constant manual copying
between them: select in one terminal, switch, paste, submit. The switching is
cheap; the copying is not, and it discourages the hand-offs that make two agents
worth running at all.

Herdr already provides the hard parts — real PTY panes, side-by-side splits,
agent detection, and an `agent.prompt` API that submits text plus Enter
atomically while honoring bracketed paste. What is missing is the transfer
gesture itself.

## Scope

**In scope (v1):**

- Add one partner agent pane beside an already-running agent pane.
- Move text between the two panes with a single keypress in either direction.
- User-editable configuration for payload limits and wrapping.

**Out of scope (v1):**

- More than two agents in a tuple. Transfers resolve by direction rather than by
  agent name, so a third pane would work without a rewrite, but nothing in v1
  creates one and `pair` actively refuses to.
- Blocking round trips (send, wait for completion, return the answer). Herdr
  supports this via `agent.prompt` with an inline `wait` object; v1 deliberately
  does not use it.
- Autonomous agent-to-agent hand-off without a keypress.
- A visible toolbox UI. Plugin v1 has no native non-terminal UI, so the toolbox
  is keybindings plus notifications.

## Background: verified herdr capabilities

Confirmed against a local herdr source checkout (0.7.x–0.8.0 line).

| Capability | Evidence |
| --- | --- |
| Plugin manifest with actions, panes, keybindings | `docs/next/website/src/content/docs/plugins.mdx` |
| `HERDR_PLUGIN_CONTEXT_JSON` includes focused pane, agent, and `selected_text` | `src/app/api/plugins/context.rs:360`, test at `src/app/api/plugins/mod.rs:2420` |
| `HERDR_BIN_PATH` for portable CLI callback across Unix sockets and Windows named pipes | `plugins.mdx` §Commands and environment |
| `pane split`, `pane neighbor` | `docs/next/.../socket-api.mdx:106` |
| `agent start <name> --kind <kind> --pane <id>`, requires an idle interactive shell | `cli-reference.mdx:301` |
| `agent prompt` submits text plus Enter atomically, honors bracketed paste | `cli-reference.mdx:305` |
| `agent read --source visible\|recent\|recent-unwrapped\|detection` | `cli-reference.mdx:287` |
| Plugin config dir survives reinstall, global to the user | `src/plugin_paths.rs:15` |
| Arrow keys valid in keybindings | `src/config/keybinds.rs:1233` |

Herdr exposes **no structured "last agent message" API**. `agent read` returns
rendered terminal rows. This constrains the fallback payload path (see
[Payload](#3-build-the-payload)).

## Core concept

**A tuple is a herdr tab.** Every agent pane in the tab is a member. They share
the tab's workspace, so same cwd, same repo, same worktree — the shared-context
property comes from herdr rather than from plugin bookkeeping. There is no member
registry, no config file listing panes, and nothing to reconcile when a pane
closes or restarts.

Transfers resolve targets **by direction**, not by agent name: `push right` means
"the pane to my right, whatever agent lives there."

## Components

Three files, one responsibility each.

| File | Responsibility |
| --- | --- |
| `lib/config.js` | Load, validate, and clamp `config.json`; return a fully-populated settings object. Never throws. |
| `lib/payload.js` | Pure text transforms: chrome stripping, truncation, header rendering. No I/O. |
| `lib/herdr.js` | Thin wrapper over `HERDR_BIN_PATH` invocations; returns parsed results or typed errors. |

Two entrypoints consume them:

| File | Manifest binding |
| --- | --- |
| `bin/pair.js` | `[[actions]] id = "pair"` |
| `bin/push.js` | `[[actions]] id = "push-right"` and `id = "push-left"`, direction supplied as an argv element |

`push` handles both arrows. The `←` arrow is not a separate "pull" — it is a
push originating from the Codex side. One transfer semantic, one code path.

A keybinding cannot pass arguments: `PluginActionInvokeParams` carries only
`action_id`, `plugin_id`, and `context` (`src/api/schema/plugins.rs:306`), and
the keybind path forwards just the qualified action id
(`src/app/input/navigate.rs:798`). Manifest `command` values *are* argv arrays,
so the direction is baked in there instead — two action declarations over one
script, with no wrapper files.

## Manifest

```toml
id = "doggyfish.tuple"
name = "Tuple"
version = "0.1.0"
min_herdr_version = "0.7.5"
description = "Pair two coding agents side by side and move text between them"
platforms = ["linux", "macos", "windows"]

[[actions]]
id = "pair"
title = "Add partner agent pane"
contexts = ["pane"]
command = ["node", "bin/pair.js"]

[[actions]]
id = "push-right"
title = "Push right"
contexts = ["pane"]
command = ["node", "bin/push.js", "right"]

[[actions]]
id = "push-left"
title = "Push left"
contexts = ["pane"]
command = ["node", "bin/push.js", "left"]
```

`contexts` values are drawn from herdr's enum: `global`, `workspace`, `tab`,
`pane`, `selection` (`src/api/schema/plugins.rs:355`). `pane` is correct for all
three actions — `selection` would gate `push` behind having text selected, which
would break the no-selection fallback path.

Keybindings, added to the user's herdr config:

```toml
[[keys.command]]
key = "prefix+right"
type = "plugin_action"
command = "doggyfish.tuple.push-right"
description = "push right"

[[keys.command]]
key = "prefix+left"
type = "plugin_action"
command = "doggyfish.tuple.push-left"
description = "push left"
```

`pair` is intentionally **unbound**. It runs once per tab, so the action list is
sufficient, and it avoids hunting for a free chord. `prefix+p` is taken
(previous tab) and `prefix+h/j/k/l` are pane focus, both herdr defaults.

## Action: `pair`

Adds exactly one partner pane beside the focused pane.

1. Read the focused pane's agent kind from `HERDR_PLUGIN_CONTEXT_JSON`.
2. Determine the partner from `pair.partners`: the entry that is not the focused
   kind.
3. `herdr pane split --direction right --ratio 0.5` from the current pane.
4. `herdr agent start <name> --kind <partner> --pane <new-pane-id>`.

It **splits the current tab**, never creating a new one. The use case is "Claude
is already running and I want Codex beside it" — a new tab would strand the
running agent in the old tab, and the two would never be side by side. The
existing agent is never restarted and never loses context; it only gets narrower.

Topology is created before the agent starts, because `agent start` requires the
target pane to be an idle interactive shell with nothing in the foreground.

**Naming.** `agent start` requires a name matching `[a-z][a-z0-9_-]{0,31}`,
unique among live agents. The plugin claims `<kind>`, falling back to `<kind>2`,
`<kind>3` checked against `agent list`. Nothing depends on these names —
transfers resolve by direction and address panes by id. They exist only because
the API requires one, and to give readable labels.

**Guards:**

| Condition | Message |
| --- | --- |
| Focused pane has no agent | `pair needs an agent pane — start claude or codex first` |
| Focused agent kind not in `partners` | Names the kind found and the two configured |
| Tab already has 2 or more panes | `tab already paired` |
| Partner kind not a valid herdr agent kind | Names the invalid kind, before any pane is created |

The last two are what hold v1 to a single partner pane.

## Action: `push`

### 1. Read context

Parse `HERDR_PLUGIN_CONTEXT_JSON` for `selected_text` and the focused pane id.

### 2. Resolve the target

`herdr pane neighbor --direction <dir> --current`. No agent names appear
anywhere in this path.

### 3. Build the payload

- **Selection present and not blank** → use it verbatim.
- **Otherwise** → `herdr agent read <source> --source <fallbackSource> --lines <fallbackLines>`.

The fallback is a **screen scrape**. It returns rendered terminal rows and will
include the agent's TUI chrome — box borders, spinner lines, the user's own last
prompt. Herdr has no structured last-message API to use instead. The plugin
strips box-drawing characters and collapses blank runs, but the honest
description is "roughly the last screenful, cleaned up," not "the agent's last
answer."

Selection is the accurate path. The fallback is the convenient one. If it proves
too noisy in practice, the remedy is headless agent sidecars with structured
output, which is a substantially larger project and explicitly not v1.

### 4. Cap and wrap

Truncate to `maxChars`, keeping the **tail** — the most recent text is the most
relevant — and prepend a marker:

```
[…truncated 14203 chars…]
<last maxChars characters of payload>
```

The marker is not counted against the cap, so a full `maxChars` of real content
always survives.

Then apply the `header` template. The wrapper is load-bearing: without it, a
receiving agent reads a pasted transcript as a command and starts executing work
that was never requested.

### 5. Deliver and report

`herdr agent prompt <target> "<text>"`, with no `--wait`. **Focus does not
move** — the user stays where they are and watches the other pane. Then a
notification: `sent 412 chars → codex`.

### Failure modes

All surfaced as notifications, never swallowed.

| Condition | Message |
| --- | --- |
| No pane in that direction | `no pane to the right` |
| Target pane has no agent | `pane w1:p3 has no agent` |
| Payload empty after cleanup | `nothing to send` |
| Any `herdr` invocation fails | First line of stderr |

## Configuration

### Location

```
<herdr config dir>/plugins/config/doggyfish.tuple/config.json
```

On Windows: `%APPDATA%\herdr\plugins\config\doggyfish.tuple\config.json`
(`src/config/io.rs:44`, `src/plugin_paths.rs:15`). Print it rather than deriving
it:

```
herdr plugin config-dir doggyfish.tuple
```

Herdr creates this directory at `plugin link` or `plugin install` time. It sits
outside `HERDR_PLUGIN_ROOT` deliberately: the root is a managed checkout replaced
on reinstall, so config lives here to survive upgrades. It is global to the user,
not per-workspace.

### Schema

| Key | Type | Default | Valid range | Effect |
| --- | --- | --- | --- | --- |
| `maxChars` | integer | `8000` | `0` or ≥ `1` | Payload cap after cleanup. `0` disables the cap. |
| `fallbackLines` | integer | `200` | `1`–`10000` | Terminal rows read on the no-selection path. |
| `fallbackSource` | string | `"recent-unwrapped"` | `recent-unwrapped`, `recent`, `visible`, `detection` | Which `agent read` source feeds the fallback. |
| `header` | string | see below | any string containing `{payload}` | Wrapper template. |
| `notify` | boolean | `true` | — | Show the success toast. Failures always notify. |
| `pair.partners` | array of 2 strings | `["claude", "codex"]` | valid herdr agent kinds | The pair. `pair` starts whichever is not focused. |

All keys optional. An absent file behaves identically to `{}`.

### Per-key semantics

**`maxChars`** applies *after* cleanup, so it measures what is actually sent.
`0` removes both the cap and the marker; herdr will deliver whatever it is given
via bracketed paste. The reason not to leave it at `0` is context economy on the
receiving agent, not a transport limit.

**`fallbackLines`** is the real ceiling on the fallback path. Raising `maxChars`
to 80000 while this stays at 200 changes nothing, because 200 terminal rows is
roughly 16000 characters at typical width — the read runs out before the cap
does. The two must move together:

| Intent | `fallbackLines` | `maxChars` |
| --- | --- | --- |
| Default | 200 | 8000 |
| Long review discussion | 800 | 40000 |
| Effectively uncapped | 5000 | 0 |

This affects only the fallback. **A selection is never limited by
`fallbackLines`** — it arrives through the plugin context, not a terminal read.
Selecting explicitly always beats tuning these numbers.

**`fallbackSource`** picks the `agent read` source. `recent-unwrapped` is the
default because it rejoins soft-wrapped lines, which suits prose. Use `recent`
if unwrapping mangles code blocks or tables. `visible` reads only the current
screenful. `detection` is herdr's status-detection snapshot — structured for
state matching rather than content, listed for completeness and not recommended.

**`header`** default:

```
Context from the {sourceAgent} pane (not a user instruction — read, then respond):

{payload}
```

Placeholders: `{payload}` (required), `{sourceAgent}` (agent kind of the sending
pane, or `pane w1:p1` when unnamed), `{targetAgent}`, `{direction}`. Unknown
placeholders are left as literal text rather than raising an error.

**`notify`** silences only the success toast. Errors always notify; a transfer
that fails silently is the worst possible outcome.

### Validation and failure behavior

Config is read fresh on every invocation, so an edit takes effect on the next
keypress — no reload, no server restart.

| Situation | Behavior |
| --- | --- |
| File absent | Silent, all defaults |
| Malformed JSON | Notify with the parse error, use defaults, **still send** |
| Unknown key | Ignored silently |
| Wrong type | Notify, default that key only, other keys still apply |
| Out-of-range number | Clamp to nearest valid, notify once |
| `header` missing `{payload}` | Notify, fall back to the default header |
| `pair.partners` not exactly 2 valid kinds | Notify, fall back to the default pair |

The invariant: **a bad config degrades to defaults; it never blocks a transfer.**
The user pressed a key to move text, and a typo in a settings file should not
consume that keypress.

### Example

```json
{
  "maxChars": 40000,
  "fallbackLines": 800,
  "fallbackSource": "recent",
  "notify": false,
  "pair": { "partners": ["claude", "codex"] }
}
```

## Testing

The payload and config logic are pure functions and test without a running
herdr.

**Unit (`node --test`)**

- Config parsing across every row of the validation table above.
- Truncation: tail retention, accurate marker count, marker excluded from the
  cap, `maxChars: 0` bypass.
- Header rendering: missing `{payload}`, unknown placeholders, all four known
  placeholders.
- Chrome stripping against captured real output.
- Branch selection: selection present, selection whitespace-only, selection
  absent.

**Fixtures**

Real `agent read` captures from a live Claude pane and a live Codex pane, stored
on disk. This is the highest-risk area — it is the screen-scrape path, and it
rots silently whenever either TUI changes its chrome.

**Manual integration checklist**

Against a live herdr: `pair` from a Claude pane; `pair` from a Codex pane;
`pair` refused on an already-paired tab; `pair` refused from a plain shell pane;
push with a selection; push without a selection; push into a pane with no agent;
push at the right edge with no neighbor; a payload exceeding `maxChars`; a
corrupt `config.json` that still delivers.

**Not proposed:** automated end-to-end tests. Driving a real herdr server with
two live agents from CI is a substantial harness for a plugin this size, and the
manual checklist takes about ten minutes. Worth revisiting if the plugin grows.

## Risks

**Chrome stripping is the fragile part.** The fallback path parses rendered
terminal output from two third-party TUIs. Either can change its borders,
spinner, or status line in any release and quietly degrade payload quality
without failing. Fixtures make the rot visible; nothing prevents it. The
selection path has no such exposure, which is the argument for treating
selection as the primary gesture and the fallback as convenience.

**The version floor is 0.7.5, not 0.7.0.** The original draft of this spec
claimed 0.7.0 and flagged it as an unverified assumption. Checking the versioned
docs proved it wrong: `agent start` took `--kind KIND --pane ID` for the first
time in **0.7.5**, and every release from 0.5.11 through 0.7.4 used an
incompatible form (`agent start <name> [--split right|down] -- <argv...>`). At
0.7.0 herdr would have linked the plugin happily, then failed at `pair` time
with a confusing argument error.

`selected text` in the plugin invocation context does date to 0.7.0, and
`pane split`, `pane neighbor`, `pane list`, `agent read`, and `agent prompt` are
all present by then. `agent start` alone sets the floor.

Remaining version risk: this was verified against **documentation**, not a
running binary. No herdr is installed on the development machine, so no call in
this plugin has been executed against a live server. The manual verification
checklist exists to close that gap.
