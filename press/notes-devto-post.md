---
title: "Notes: a local-first Notion alternative in a single Go binary"
published: false
tags: go, opensource, productivity, showdev
cover_image: https://notes.xpai.uk/assets/shot-dark.png
---

I wanted the block-and-page model of Notion without the cloud. So I built **Notes** — a desktop notes app where every page is a plain JSON file in a folder you pick, shipped as one small Go binary.

![Notes, dark theme](https://notes.xpai.uk/assets/shot-dark.png)

## What it does

- **Block editor** — press `/` for headings, to-dos, lists, quotes, callouts, code, tables, toggles and databases. Markdown shortcuts work as you type.
- **Pages in pages** — nested pages, `[[links]]`, backlinks, a graph, and a floating page outline.
- **Databases** — table, board, list, gallery and calendar views over typed properties.
- **History, find & replace, copy as image** — every page keeps recent versions you can restore; any selection copies as a PNG.
- **Sync without a server** — point a vault at WebDAV or SMB; concurrent edits merge paragraph by paragraph.
- **Light, dark, English and 简体中文.**

## Why Go, not Electron

Notes is built with **Go + MyGo**, which renders a React 19 UI inside the platform's *own* web view (WKWebView on macOS, WebKitGTK on Linux, WebView2 on Windows). One small binary, fast start, no Electron-sized footprint.

A page is JSON; a vault is a folder:

```
MyVault/
├── pages/<page id>.json
├── attachments/...
└── .notes/          history, conflicts, workspace
```

Writes are deterministic and atomic, and external edits are merged record by record — so you can hand-edit a file or version the folder with git without corrupting anything.

## For tinkerers

- **MCP server** — expose the vault to AI agents over the Model Context Protocol: search, read/edit pages, batch edits, manage databases, restore history.
- **Smart paste** — Markdown pastes into real blocks; pasted code detects its own language.
- **Inline LaTeX math** with KaTeX.
- **Signed updates** verified with a signing key.

## Honest limitations

macOS is ad-hoc signed, not notarized; Windows isn't code-signed; only macOS is verified on a running app so far. Sync interval is fixed at five minutes, and the desktop app can't export a vault yet. It's an independent adaptation of Terminus Notes (AGPL-3.0).

## Get it

- Source: https://github.com/mcxen/notes
- Site: https://notes.xpai.uk
- Downloads: https://github.com/mcxen/notes/releases

Feedback very welcome — especially from anyone running it on Windows or Linux.
