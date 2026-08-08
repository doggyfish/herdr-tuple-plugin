import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePayload, renderHeader, stripChrome, truncateTail } from "../lib/payload.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(HERE, "fixtures", name), "utf8");

test("stripChrome removes box drawing and keeps the content", () => {
  const input = ["╭──────────────╮", "│ hello world  │", "╰──────────────╯"].join("\n");
  assert.equal(stripChrome(input), "hello world");
});

test("stripChrome removes braille spinner frames", () => {
  assert.equal(stripChrome("⠹ Thinking…"), "Thinking…");
});

test("stripChrome collapses blank runs to a single blank line", () => {
  assert.equal(stripChrome("a\n\n\n\n\nb"), "a\n\nb");
});

test("stripChrome trims leading and trailing blank lines", () => {
  assert.equal(stripChrome("\n\n  \nkeep\n\n  \n"), "keep");
});

test("stripChrome on empty or non-string input yields an empty string", () => {
  assert.equal(stripChrome(""), "");
  assert.equal(stripChrome(undefined), "");
  assert.equal(stripChrome(null), "");
});

test("stripChrome preserves indentation inside code blocks", () => {
  const input = "function f() {\n    return 1;\n}";
  assert.equal(stripChrome(input), input);
});

test("truncateTail keeps the tail and reports the drop", () => {
  const input = "abcdefghij";
  const out = truncateTail(input, 4);
  assert.equal(out.truncated, true);
  assert.equal(out.dropped, 6);
  assert.ok(out.text.endsWith("ghij"), "keeps the last 4 chars");
  assert.match(out.text, /^\[…truncated 6 chars…\]\n/);
});

test("truncateTail does not count the marker against the cap", () => {
  const input = "x".repeat(100);
  const out = truncateTail(input, 10);
  const body = out.text.split("\n").slice(1).join("\n");
  assert.equal(body.length, 10, "a full maxChars of real content survives");
});

test("truncateTail leaves short text untouched", () => {
  const out = truncateTail("short", 8000);
  assert.deepEqual(out, { text: "short", truncated: false, dropped: 0 });
});

test("truncateTail at exactly the cap does not truncate", () => {
  const out = truncateTail("abcd", 4);
  assert.equal(out.truncated, false);
  assert.equal(out.text, "abcd");
});

test("truncateTail with maxChars 0 disables the cap", () => {
  const input = "y".repeat(50_000);
  const out = truncateTail(input, 0);
  assert.equal(out.truncated, false);
  assert.equal(out.text.length, 50_000);
});

test("renderHeader substitutes all known placeholders", () => {
  const out = renderHeader("{direction} {sourceAgent}->{targetAgent}: {payload}", {
    payload: "body",
    sourceAgent: "claude",
    targetAgent: "codex",
    direction: "right",
  });
  assert.equal(out, "right claude->codex: body");
});

test("renderHeader leaves unknown placeholders as literal text", () => {
  const out = renderHeader("{nope} {payload}", { payload: "body" });
  assert.equal(out, "{nope} body");
});

test("renderHeader does not substitute inside the payload", () => {
  const out = renderHeader("{sourceAgent}: {payload}", {
    payload: "literal {sourceAgent} stays",
    sourceAgent: "claude",
  });
  assert.equal(out, "claude: literal {sourceAgent} stays");
});

test("renderHeader tolerates a missing sourceAgent", () => {
  const out = renderHeader("{sourceAgent}: {payload}", { payload: "body" });
  assert.equal(out, "{sourceAgent}: body");
});

test("choosePayload prefers the highest-priority non-blank candidate", () => {
  assert.deepEqual(
    choosePayload([
      { source: "selection", text: "picked" },
      { source: "clipboard", text: "copied" },
      { source: "fallback", text: "scraped" },
    ]),
    { text: "picked", source: "selection" },
  );
});

test("choosePayload skips blank candidates in order", () => {
  for (const blank of [undefined, null, "", "   ", "\n\t "]) {
    assert.deepEqual(
      choosePayload([
        { source: "selection", text: blank },
        { source: "clipboard", text: "copied" },
        { source: "fallback", text: "scraped" },
      ]),
      { text: "copied", source: "clipboard" },
      `expected clipboard to win over ${JSON.stringify(blank)}`,
    );
  }
});

test("choosePayload reaches the fallback when selection and clipboard are blank", () => {
  assert.deepEqual(
    choosePayload([
      { source: "selection", text: undefined },
      { source: "clipboard", text: "   " },
      { source: "fallback", text: "scraped" },
    ]),
    { text: "scraped", source: "fallback" },
  );
});

test("choosePayload reports the last source when every candidate is blank", () => {
  assert.deepEqual(
    choosePayload([
      { source: "selection", text: undefined },
      { source: "fallback", text: "" },
    ]),
    { text: "", source: "fallback" },
  );
});

test("choosePayload on an empty candidate list is safe", () => {
  assert.deepEqual(choosePayload([]), { text: "", source: "fallback" });
});

test("claude pane fixture cleans up to readable prose", () => {
  const cleaned = stripChrome(fixture("claude-recent.txt"));
  assert.ok(cleaned.includes("retry loop in client.rs:88 drops errors"));
  assert.ok(!/[─╭╰│]/.test(cleaned), "no box drawing survives");
  assert.ok(!/^\s*$/.test(cleaned), "not blank");
});

test("codex pane fixture cleans up to readable prose", () => {
  const cleaned = stripChrome(fixture("codex-recent.txt"));
  assert.ok(cleaned.includes("wrapped in a tokio::select"));
  assert.ok(!/[─╭╰│]/.test(cleaned), "no box drawing survives");
});
