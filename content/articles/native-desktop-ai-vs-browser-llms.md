---
title: "AI Agents"
slug: "native-desktop-ai-vs-browser-llms"
searchTitle: "Browser file tools: Upload, download and save"
coverImage: "/blog/local-ai-coding-agent-windows-offline.svg"
publishedAt: "2026-10-07T12:00:00.000Z"
description: "Compare file pickers, drag and drop, downloads and permission-based file handles. See why uploading one file does not grant an agent access to your repo."
---

# Browser file tools for coding agents: Uploads and downloads

A browser coding agent can read a file you select or drop onto a web page and offer a changed copy as a download. Selecting a file does not upload it by itself or grant access to neighboring files.

## Which tool grants which capability?

| Action | What the page gets | What it does not get |
| --- | --- | --- |
| Choose a file or drag it onto the page | A File object for each selected item | Permission to browse its parent folder |
| Submit an upload | The application can transmit the selected bytes to its server | A live connection to the original file |
| Download generated output | The browser can save a new copy, for example from a Blob URL | Automatic permission for the page to overwrite the original |
| Grant a file or directory handle | In supporting browsers, the File System Access API can request scoped read or write access | Unrestricted disk or shell access |

For example, to ask about a build failure, select the relevant source file and a redacted error excerpt. Check where the service sends uploads before submitting them. If the answer includes a patch, download it separately and inspect the diff rather than replacing your working copy unread.

## When you need a working tree

Turaen's [browser preview](/preview) only demonstrates the interface. It does not upload local files or run tests. In the [Windows desktop workspace](/), the folder picker grants access to a repository and the desktop bridge performs approved operations. A model response alone cannot modify either copy.

See [MDN's File API examples](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications) for browser selection, or the [Windows quickstart](/docs/windows-quickstart) to review a change against an actual repository.
