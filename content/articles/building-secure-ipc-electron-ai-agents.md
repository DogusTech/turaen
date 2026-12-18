---
title: "Engineering"
slug: "building-secure-ipc-electron-ai-agents"
coverImage: "/cover-electron-ipc.jpg"
publishedAt: "2026-10-07T14:30:00.000Z"
description: "Trace a file request from Electron's renderer through preload to the main process. See where folder grants, bounded reads and edit approvals belong."
---

# Electron IPC bridge: How an agent gets file access

An IPC bridge carries requests between processes. In Turaen, the Electron renderer asks for a workspace operation through preload; the desktop side checks the selected folder before accessing disk. The local Ollama model proposes actions but does not receive a filesystem handle.

## Follow a request to read a file

1. The developer selects the repository folder in the desktop app. Opening a chat or naming a path in a prompt is not a folder grant.
2. The renderer calls a method exposed by `contextBridge` in `preload.js`. The bridge sends an IPC message instead of exposing Node's `fs` module to page code.
3. Desktop workspace tools check the requested path against the granted root. A path under the root by name alone is not enough: linked files can point elsewhere.
4. The compact local agent reads a bounded slice. Ollama receives the relevant context, not ongoing access to the folder.

## Keep reads, edits and commands separate

A successful read is not approval to write. For an existing file the compact agent checks the on-disk text against its read before applying an edit. If the text changed meanwhile, reread it and inspect the new diff rather than applying a stale replacement.

Manual Review prompts for edits and commands. A command can have effects beyond its working directory, including network access; an IPC bridge is not an operating-system sandbox. In strict local-only mode the compact agent does not launch subprocesses.

Compare [browser file permissions](/blog/native-desktop-ai-vs-browser-llms) or try the [first local edit on Windows](/docs/windows-quickstart).
