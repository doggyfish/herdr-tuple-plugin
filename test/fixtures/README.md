# Fixtures

**These are synthetic approximations, not real captures.**

The design spec calls for real `herdr agent read` output from a live Claude pane
and a live Codex pane. Producing those requires a running herdr server with both
agents attached, which was not available when these were written. The files here
are hand-authored to exercise the chrome-stripping paths — box borders, spinner
frames, status lines, blank runs — but they are a guess at the real thing.

Replace them with genuine captures at the first opportunity:

```bash
herdr agent read <claude-pane> --source recent-unwrapped --lines 200 \
  | jq -r .result.read.text > claude-recent.txt

herdr agent read <codex-pane> --source recent-unwrapped --lines 200 \
  | jq -r .result.read.text > codex-recent.txt
```

Then re-run `npm test` and fix whatever breaks. Breakage at that point is the
tests doing their job: it means the real chrome differs from the guess, which is
exactly the risk these fixtures exist to catch.
