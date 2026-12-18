---
title: "Ollama Coding on Windows"
slug: "ollama-coding-windows-local-terminal"
description: "Run Ollama in Windows PowerShell, list installed models and check the local API. Learn why starting a model does not let it read or edit your repository."
coverImage: "/blog/ollama-coding-windows-local-terminal.svg"
publishedAt: "2026-11-03T17:45:00.000Z"
---

# Run Ollama in Windows PowerShell and check a model

Start Ollama on Windows and open PowerShell. Run ollama list to see installed models, then ollama run followed by a model name to start a chat. The prompt cannot read files just because PowerShell is open in your repository.

If `ollama list` already shows `qwen2.5-coder:3b`, skip the pull. If it shows another coding model, use that exact name with `ollama run`.

```powershell
ollama list
ollama pull qwen2.5-coder:3b
ollama run qwen2.5-coder:3b
```

At the model prompt, ask it to explain a short function, then type `/bye` to return to PowerShell. The pull needs network access; skip it if that exact model is already installed. If PowerShell cannot find `ollama`, reopen the terminal after installing the [Windows app](https://docs.ollama.com/windows).

To separate a service problem from a missing model, run `Invoke-RestMethod http://localhost:11434/api/tags` in PowerShell. A connection error means the local endpoint did not answer. A response without your model means the service is reachable: check its installed tags before changing your agent settings.

## What Ollama does for coding

Ollama provides a local API for running language models on your computer. A desktop coding agent can send a conversation to that API and receive an answer without sending the repository to a hosted chat service.

For development work, the model can help with:

- Explaining unfamiliar code
- Finding likely causes of errors
- Writing tests and documentation
- Refactoring repetitive code
- Planning a migration
- Reviewing a terminal error

Ollama itself does not automatically know where your files are or how to modify them. Those capabilities come from the application that connects the model to your filesystem and terminal.

## How to connect Ollama to a Windows project

A useful local coding setup has four layers:

1. **The Ollama model** generates reasoning and proposed actions.
2. **The desktop application** selects a project folder and manages the conversation.
3. **The local bridge** reads files, writes files, and runs commands.
4. **The result log** reports what actually happened.

The desktop application should ask you to select a workspace first. It can then create a file tree such as:

```text
[DIR] src
[FILE] package.json
[FILE] src/app.tsx
[FILE] src/lib/api.ts
```

The tree gives the model orientation without blindly placing every file on the context window. When the model needs a specific file, it should request that file explicitly.

## Can Ollama read and edit local files?

No. A model served by Ollama can request a tool, but the calling application decides whether to read a file or apply a change. Follow the [Windows folder setup](/docs/windows-quickstart) to grant a repository to the desktop workspace rather than pasting an absolute path into a prompt.

For example, ask the agent to read a function in `src/lib/api.ts`. The compact local agent reads a slice inside the granted folder. An edit must match the current file; if you change it in another editor first, have the agent reread it. Review the path and changed lines before approving a write. The [IPC bridge guide](/blog/building-secure-ipc-electron-ai-agents) explains where these checks belong.

## Running terminal commands with a local AI agent

Terminal automation is useful for tasks such as:

```xml
<run_command>npm test</run_command>
```

The command should run with the selected project as its working directory. The agent should receive the real exit code, standard output, and standard error. This prevents a common failure mode where an AI describes a successful test run that never happened.

For safety, a desktop agent should:

- Run commands only in the selected workspace by default
- Show the command before or while it runs
- Return the actual output
- Preserve failed commands as visible evidence
- Avoid silently running destructive system commands

## Local AI coding versus cloud coding assistants

Local Ollama workflows are especially useful when privacy, offline access, or low latency matters. A cloud assistant may be better for large reasoning tasks, remote CI/CD, or overnight work.

| Need | Local Ollama workflow | Cloud coding workflow |
| --- | --- | --- |
| Private source code | Strong fit | Depends on provider and configuration |
| Offline development | Strong fit | Not available without a connection |
| Large-scale reasoning | Depends on local hardware/model | Often stronger |
| Local terminal access | Direct through desktop bridge | Requires a remote worker or bridge |
| Overnight execution | Requires the computer to stay available | Strong fit with cloud control plane |

The practical answer is often hybrid. Use local Ollama while you are working, then hand suitable tasks to a controlled cloud workflow when your laptop is closed.

## Common Ollama coding mistakes on Windows

### Treating the model response as a file change

Text that says “I created the file” is not proof. Check the file contents and modification time, or require the desktop bridge to report a successful write.

### Sending the entire computer to the model

A coding agent should use a selected workspace rather than dumping personal folders, credentials, or unrelated files into the context.

### Running commands from the wrong directory

The same command can produce different results depending on its working directory. Always run project commands with the repository root as `cwd`.

### Forgetting model and endpoint differences

The local Ollama endpoint and a remote Azure-hosted Ollama endpoint are different execution paths. A remote model can reason about local files only when the desktop application sends the relevant context and executes approved actions locally.

## Using Turaen with Ollama on Windows

Turaen turns a local Ollama model into a desktop engineering workflow. You select a project folder, and the local agent can inspect its tree, request files, run commands, and apply structured changes through the Windows desktop bridge.

Turaen also supports a hybrid workflow: local execution during the day and cloud-controlled engineering tasks when longer-running work is more appropriate. The result is a clearer separation between:

- **Local work:** private files, fast feedback, and direct terminal access
- **Cloud work:** background investigation, CI/CD, and overnight progress

Inspect the file diff and command output to verify what changed.

## Final checklist

Before using any local AI coding agent on a production repository, confirm that it can:

- Select and remember the intended workspace
- Read files through explicit actions
- Keep writes inside the workspace
- Run commands with the correct working directory
- Display real command output
- Distinguish proposed changes from applied changes
- Explain the final result clearly

## Continue learning

- [Run an AI coding agent locally on Windows](https://turaen.com/blog/local-ai-coding-agent-windows-offline)
- [How Turaen protects workspace file access](https://turaen.com/security)
- [Read the Turaen documentation](https://turaen.com/docs)

## Download Turaen for Windows

If you want to connect local Ollama coding to a Windows engineering workspace, download Turaen from the Microsoft Store:

[Download Turaen from Microsoft Store](https://apps.microsoft.com/detail/9p9sfwqgbsk7)
