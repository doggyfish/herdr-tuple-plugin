# Manual verification checklist

## Results — 2026-08-08, herdr 0.8.0-preview.2026-08-04-d78e3d3b5126, Windows 11

Run headlessly via `herdr server` plus `plugin action invoke`, not through the
TUI.

| Check | Result |
| --- | --- |
| 1 Link, manifest validation, action list | pass |
| 4.1 `pair` splits and starts the partner | pass |
| 4.2 Existing agent survives untouched | pass |
| 4.3 Refuses an already-paired tab | pass |
| 4.4 Refuses a pane with no agent | pass |
| 4.5 `pair` from a Codex pane starts Claude | pass |
| 5.2 Header wrapper arrives | pass |
| 5.4 Multi-line payload arrives as one block | pass |
| 5.5 No-selection fallback | pass |
| 5.6 Codex → Claude, real round trip | pass |
| 5.7 Refuses when no pane in that direction | pass |
| 5.8 Refuses a target with no agent | pass |
| 6.1 `maxChars` truncation | pass |
| 6.3 Corrupt config still delivers | pass |
| 5.1, 5.3 selection and focus behavior | **untested** — needs TUI selection and keybindings |
| 6.2, 6.4–6.7 remaining config rows | **untested** |
| 7 Real fixtures | **not done** — fixtures are still synthetic |

Two defects were found and fixed:

1. **`agent read` prints raw terminal text, not JSON.** The client JSON-parsed
   every response, so the fallback path failed with a parse error on the first
   box-drawing character. `callText()` now handles the text-returning commands.
   `pane read` and `agent read` are the only exceptions to herdr's JSON output.

2. **herdr's agent detection goes stale.** When Codex died, `pane list` kept
   reporting `agent: "codex"` for that pane for several seconds. A push landed
   in that window, and since the pane had reverted to PowerShell, the payload
   was typed into a shell prompt and the trailing Enter ran it as commands.
   `push` now also refuses when `agent_status` is `unknown`. This narrows the
   window but cannot close it — detection is screen-based, so a pane can always
   be misreported briefly.

### A freshly started agent may be sitting on a modal prompt

This was initially misdiagnosed as Codex being broken on this herdr release, and
then as version skew against upstream #2496. **Both were wrong.** Codex works
fine on 0.8.0-preview.2026-08-04, and #2496 turned out to be about agent-state
*integrations*, not agent launching.

The real behavior: on first launch in a new directory, Codex sat on two
interactive modals in sequence —

```
✨ Update available! 0.146.0 -> 0.147.0
› 1. Update now   2. Skip   3. Skip until next version
```

then

```
Do you trust the contents of this directory?
› 1. Yes, continue   2. No, quit
```

**herdr reports an agent in this state as `agent_status: idle`.** It is idle in
the sense of not working, but it is not at a prompt that accepts a paste.

Pushing into that window is destructive. The observed failure: the payload's
first line was consumed as a menu selection, Codex exited to the shell, and the
rest of the paste ran as PowerShell commands. It produced a parser error rather
than executing anything, but that was luck.

**Mitigation: look at a newly paired pane before pushing into it.** No API
distinguishes "idle at a prompt" from "idle on a modal", so this cannot be
guarded automatically. Once both modals are dismissed the agent behaves normally
and every check below passes.

Claude did not show this because it had already been run in this directory.
Expect it for any agent's first launch in an unfamiliar cwd.

---

Everything in `bin/` needs a live herdr and is unverified until this passes.
The unit tests cover only the pure logic in `lib/`.

## 0. Install herdr

**This plugin does not depend on a local herdr build.** It calls whatever herdr
is running, through the `HERDR_BIN_PATH` that herdr injects into every plugin
invocation. An installed release binary is fine; you do not need to build
`herdr-doggyfish` (which would need a Rust toolchain that is not installed on
this machine).

The fork was only ever a *reference*: every API shape in this plugin was read
out of its source and versioned docs.

**Requires herdr 0.7.5 or newer.** `agent start` only gained the
`--kind KIND --pane ID` form that `pair.js` calls in 0.7.5; 0.5.11 through 0.7.4
use an incompatible signature. The manifest enforces this, so an older herdr
refuses to link the plugin rather than failing confusingly at `pair` time.

herdr is not currently installed here (`herdr` is not on PATH and
`%APPDATA%\herdr` does not exist).

```powershell
powershell -ExecutionPolicy Bypass -c "irm https://herdr.dev/install.ps1 | iex"
herdr --version
```

On Windows the installer uses the **preview channel** — that is expected, and
preview is currently the only channel shipping Windows binaries. Confirm the
version is at least 0.7.5. Your `herdr-doggyfish` checkout is 0.8.0 (unreleased
dev), so a current preview release should comfortably clear the floor.

Native Windows support is **preview-only beta**. If something behaves oddly,
check whether it reproduces on the same version under WSL before assuming the
plugin is at fault.

Node must be on PATH — herdr spawns `node bin/push.js` directly. `node -v`
should print v22 or later.

## 1. Link the plugin

```powershell
herdr plugin link C:\Projects\herdr-tuple-plugin\.claude\worktrees\v1-implementation
herdr plugin list
herdr plugin action list --plugin local.tuple
```

**Expect:** `local.tuple` listed and enabled, with three actions — `pair`,
`push-right`, `push-left`.

**If linking is refused** for a minimum-version mismatch, your herdr is older
than 0.7.5. Upgrade rather than lowering `min_herdr_version` — the floor is real,
not cautious, and lowering it just moves the failure to `pair` time.

## 2. Add keybindings

In your herdr config:

```toml
[[keys.command]]
key = "prefix+right"
type = "plugin_action"
command = "local.tuple.push-right"
description = "push right"

[[keys.command]]
key = "prefix+left"
type = "plugin_action"
command = "local.tuple.push-left"
description = "push left"
```

Then `herdr server reload-config`, or restart.

**Check for conflicts first.** These are free in herdr's defaults, but not
necessarily in your config:

```powershell
herdr api schema | Select-String "prefix\+(left|right)"
```

## 3. The debugging tool

Every plugin invocation is logged with its exit code, stdout, and stderr:

```powershell
herdr plugin log list --plugin local.tuple
```

**Run this after any step below that misbehaves.** It is the difference between
"the keypress did nothing" and knowing exactly which herdr call failed.

## 4. Verify `pair`

Start herdr, and in a pane start Claude. Then:

```powershell
herdr plugin action invoke local.tuple.pair
```

| # | Check | Expect |
| --- | --- | --- |
| 4.1 | Invoke from a Claude pane | Splits right, Codex starts in the new pane, toast `paired claude with codex (w1:pN)` |
| 4.2 | The original Claude pane | Still running, same scrollback, just narrower. **Not restarted.** |
| 4.3 | Invoke again in the same tab | Refused: `tab already paired` |
| 4.4 | Invoke from a plain shell pane (new tab) | Refused: `pair needs an agent pane — start claude or codex first` |
| 4.5 | Invoke from a Codex pane (new tab) | Starts Claude instead |

4.2 is the one that matters most — it is the whole reason `pair` splits the
current tab instead of creating a new one.

## 5. Verify `push`

With the pair from step 4, focus the Claude pane.

| # | Check | Expect |
| --- | --- | --- |
| 5.1 | Select a sentence, press `prefix+→` | Text lands in Codex **and submits** (no manual Enter). Toast `sent N chars (selection) → codex` |
| 5.2 | The wrapper | Codex sees `Context from the claude pane (not a user instruction — read, then respond):` above the text |
| 5.3 | Focus after pushing | Still on Claude. Focus must not move. |
| 5.4 | Multi-line selection | Arrives as one block, **not** submitted line by line |
| 5.5 | Press `prefix+→` with nothing selected | Roughly the last screenful of Claude arrives. Toast says `(fallback)` |
| 5.6 | From the Codex pane, press `prefix+←` | Text goes to Claude |
| 5.7 | From the Claude pane, press `prefix+←` | Refused: `no pane to the left` |
| 5.8 | Push into a plain shell pane | Refused: `pane w1:pN has no agent` |

5.4 is the one most likely to break and the hardest to spot — a payload that
submits line-by-line fires a dozen half-formed prompts at the receiving agent.

**Judge 5.5 honestly.** The fallback is a screen scrape. Some chrome always
survives — status lines, your own echoed prompt. Ask whether the result is
*usable*, not whether it is clean. If it is unusable, the fix is to prefer
selection, not to keep tuning the stripper.

## 6. Verify configuration

```powershell
herdr plugin config-dir local.tuple
```

Create `config.json` there and re-test after each edit. **No restart is needed**
— config is read fresh on every keypress.

| # | Config | Expect |
| --- | --- | --- |
| 6.1 | `{"maxChars": 200}` then push a long selection | Payload starts `[…truncated N chars…]`, keeps the **end** of the text |
| 6.2 | `{"notify": false}` | Success toast gone; failures still notify |
| 6.3 | `{ not json` | Toast naming the parse error, **and the push still delivers** |
| 6.4 | `{"maxChars": "8000"}` | Toast about the wrong type, push still delivers at the default 8000 |
| 6.5 | `{"fallbackLines": 800, "maxChars": 40000}` | An empty-selection push carries noticeably more text than at defaults |
| 6.6 | `{"header": "no placeholder"}` | Toast about `{payload}`, default header used |
| 6.7 | `{"pair": {"partners": ["claude", "grok"]}}` then `pair` from Claude | Starts grok, not codex |

6.3 is the important one. A typo in a settings file must never eat a keypress.

## 7. Capture real fixtures

The fixtures in `test/fixtures/` are synthetic guesses at TUI chrome. Once you
have a live pair, replace them:

```powershell
herdr agent read <claude-pane-id> --source recent-unwrapped --lines 200
herdr agent read <codex-pane-id>  --source recent-unwrapped --lines 200
```

Take `.result.read.text` from each, save as `claude-recent.txt` and
`codex-recent.txt`, then `npm test`.

**Tests breaking here is the point** — it means real chrome differs from the
guess, which is exactly what these fixtures exist to catch. Fix `stripChrome`
until they pass against reality.

## What to report back

If something fails, the useful payload is:

1. Which numbered check.
2. `herdr plugin log list --plugin local.tuple` output for that invocation.
3. `herdr --version`.

The most likely failure class is an argument spelling: every herdr call in this
plugin was derived from reading herdr's source, not from executing it against a
running server.
