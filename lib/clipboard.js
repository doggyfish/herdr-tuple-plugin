import { spawnSync } from "node:child_process";

function run(command, args) {
  const proc = spawnSync(command, args, { encoding: "utf8", windowsHide: true });
  if (proc.error || proc.status !== 0) return null;
  const text = proc.stdout;
  return typeof text === "string" && text !== "" ? text : null;
}

/**
 * Read the system clipboard, or null if it is empty or unreadable.
 *
 * herdr copies on drag-select and then clears its own selection, so by the time
 * a keybinding fires the plugin, `selected_text` is gone but the text the user
 * highlighted is on the clipboard. That makes the clipboard the only place a
 * mouse selection survives.
 *
 * Never throws; a missing helper binary just yields null.
 */
export function readClipboard() {
  if (process.platform === "win32") {
    return run("powershell", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-Clipboard -Raw",
    ]);
  }
  if (process.platform === "darwin") {
    return run("pbpaste", []);
  }
  return (
    run("wl-paste", ["--no-newline"]) ??
    run("xclip", ["-selection", "clipboard", "-o"]) ??
    run("xsel", ["--clipboard", "--output"])
  );
}
