---
title: "Code Review"
slug: "online-code-review-tools"
coverImage: "/blog/ollama-coding-windows-local-terminal.svg"
publishedAt: "2026-10-06T12:04:41.975Z"
description: "Review an agent's proposed edit before it writes to disk. Check the actual Git diff, run a focused test and use its exit status to judge the result."
---

# Review agent edits: Check the diff and test result

A proposed patch tells you what the agent wants to change. A working-tree diff tells you what changed on disk. Neither establishes that the code behaves correctly: for that, run a check that exercises the changed behavior.

## A review loop for one bug

Suppose a retry handler waits milliseconds when the input specifies seconds. First run a focused test with a known delay and confirm it fails on the expected assertion. A missing dependency is a setup failure, not evidence of this bug.

In [Turaen's Windows workspace](/), select Manual Review. Ask for the smallest edit that fixes the failing case. Before approving, inspect the path and changed lines: did the agent correct the conversion or just weaken the test? Unlike accepting automatic writes, this keeps the decision before the change is applied.

After the write, check the repository, including any untracked files:

```powershell
git status --short
git diff
git diff --check
```

`git diff` shows unstaged changes to tracked files. Use `git diff --cached` for staged changes. `git diff --check` checks patch formatting, not runtime behavior.

Rerun the same focused test from the same directory. In PowerShell, inspect `$LASTEXITCODE` immediately after the native test command. A zero exit status means that command succeeded, not that every path is correct. If the test did not run, record the result as unverified.

The [Windows quickstart](/docs/windows-quickstart) shows the approval flow and how to run checks yourself when strict local-only mode blocks agent subprocesses.
