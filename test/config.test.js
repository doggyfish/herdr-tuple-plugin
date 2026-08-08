import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, DEFAULT_HEADER, applyConfig, parseConfig, loadConfig } from "../lib/config.js";

test("absent file yields defaults with no warnings", () => {
  const { settings, warnings } = parseConfig(undefined);
  assert.deepEqual(warnings, []);
  assert.equal(settings.maxChars, 8000);
  assert.equal(settings.fallbackLines, 200);
  assert.equal(settings.fallbackSource, "recent-unwrapped");
  assert.equal(settings.header, DEFAULT_HEADER);
  assert.equal(settings.notify, true);
  assert.deepEqual(settings.pair.partners, ["claude", "codex"]);
});

test("empty object behaves identically to an absent file", () => {
  assert.deepEqual(parseConfig("{}"), parseConfig(undefined));
});

test("loadConfig on a missing directory yields defaults silently", () => {
  const { settings, warnings } = loadConfig("/nonexistent/tuple/config/dir");
  assert.deepEqual(warnings, []);
  assert.equal(settings.maxChars, DEFAULTS.maxChars);
});

test("malformed JSON warns but still yields usable defaults", () => {
  const { settings, warnings } = parseConfig("{ not json ");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^config\.json: /);
  assert.equal(settings.maxChars, 8000);
});

test("a non-object JSON document falls back to defaults", () => {
  const { settings, warnings } = parseConfig("[1, 2, 3]");
  assert.equal(warnings.length, 1);
  assert.equal(settings.maxChars, 8000);
});

test("unknown keys are ignored silently", () => {
  const { settings, warnings } = parseConfig('{"nope": 1, "maxChars": 100}');
  assert.deepEqual(warnings, []);
  assert.equal(settings.maxChars, 100);
});

test("a wrong type defaults that key only, leaving others applied", () => {
  const { settings, warnings } = parseConfig('{"maxChars": "8000", "fallbackLines": 500}');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^maxChars: /);
  assert.equal(settings.maxChars, 8000, "bad key falls back");
  assert.equal(settings.fallbackLines, 500, "good key still applies");
});

test("maxChars of 0 is valid and means unlimited", () => {
  const { settings, warnings } = applyConfig({ maxChars: 0 });
  assert.deepEqual(warnings, []);
  assert.equal(settings.maxChars, 0);
});

test("a negative maxChars clamps to 0 with a warning", () => {
  const { settings, warnings } = applyConfig({ maxChars: -5 });
  assert.equal(warnings.length, 1);
  assert.equal(settings.maxChars, 0);
});

test("a non-integer maxChars is rejected", () => {
  const { settings, warnings } = applyConfig({ maxChars: 1.5 });
  assert.equal(warnings.length, 1);
  assert.equal(settings.maxChars, 8000);
});

test("fallbackLines clamps to its range", () => {
  assert.equal(applyConfig({ fallbackLines: 0 }).settings.fallbackLines, 1);
  assert.equal(applyConfig({ fallbackLines: 99999 }).settings.fallbackLines, 10000);
  assert.equal(applyConfig({ fallbackLines: 800 }).settings.fallbackLines, 800);
  assert.equal(applyConfig({ fallbackLines: 0 }).warnings.length, 1);
});

test("fallbackSource accepts only herdr read sources", () => {
  assert.equal(applyConfig({ fallbackSource: "recent" }).settings.fallbackSource, "recent");
  assert.equal(applyConfig({ fallbackSource: "visible" }).settings.fallbackSource, "visible");
  const bad = applyConfig({ fallbackSource: "scrollback" });
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.settings.fallbackSource, "recent-unwrapped");
});

test("a header without {payload} is rejected", () => {
  const { settings, warnings } = applyConfig({ header: "no placeholder here" });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /\{payload\}/);
  assert.equal(settings.header, DEFAULT_HEADER);
});

test("a header containing {payload} is accepted", () => {
  const { settings, warnings } = applyConfig({ header: "From {sourceAgent}:\n{payload}" });
  assert.deepEqual(warnings, []);
  assert.equal(settings.header, "From {sourceAgent}:\n{payload}");
});

test("submit defaults to false and accepts booleans only", () => {
  assert.equal(applyConfig({}).settings.submit, false);
  assert.equal(applyConfig({ submit: true }).settings.submit, true);
  const bad = applyConfig({ submit: "yes" });
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.settings.submit, false);
});

test("useClipboard defaults to true and accepts booleans only", () => {
  assert.equal(applyConfig({}).settings.useClipboard, true);
  assert.equal(applyConfig({ useClipboard: false }).settings.useClipboard, false);
  const bad = applyConfig({ useClipboard: 1 });
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.settings.useClipboard, true);
});

test("notify accepts booleans only", () => {
  assert.equal(applyConfig({ notify: false }).settings.notify, false);
  const bad = applyConfig({ notify: "no" });
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.settings.notify, true);
});

test("pair.partners requires exactly two valid, distinct agent kinds", () => {
  const ok = applyConfig({ pair: { partners: ["claude", "grok"] } });
  assert.deepEqual(ok.warnings, []);
  assert.deepEqual(ok.settings.pair.partners, ["claude", "grok"]);

  for (const bad of [
    { partners: ["claude"] },
    { partners: ["claude", "codex", "grok"] },
    { partners: ["claude", "notanagent"] },
    { partners: ["claude", "claude"] },
    { partners: "claude,codex" },
  ]) {
    const result = applyConfig({ pair: bad });
    assert.equal(result.warnings.length, 1, `expected a warning for ${JSON.stringify(bad)}`);
    assert.deepEqual(result.settings.pair.partners, ["claude", "codex"]);
  }
});

test("defaults are not mutated across calls", () => {
  const first = applyConfig({ pair: { partners: ["claude", "grok"] } });
  first.settings.pair.partners.push("codex");
  const second = applyConfig({});
  assert.deepEqual(second.settings.pair.partners, ["claude", "codex"]);
  assert.deepEqual(DEFAULTS.pair.partners, ["claude", "codex"]);
});
