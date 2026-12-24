# Changelog

## 0.1.16

### 中文

- **长文档性能**：减少编辑器重复布局、工具提示和图标节点的创建；保留全部文本、表格及无障碍编辑控件。优化大型页面上的选择、查找和侧栏定位。
- **本地保存**：普通正文编辑仅更新变更的块和相关元数据，避免 IndexedDB 提交后重复读取整个笔记库；跨窗口同步、结构变更和原子写入机制保持不变。
- 在同一 Linux Chromium 测试环境的 5000 块合成文档中，打开时间由 18.45 秒缩短到 11.36 秒，输入到本地保存完成的中位时间由 3.09 秒缩短到 1.09 秒。实际桌面环境和文档内容会影响结果。

### English

- **Long-document performance**: Reduce repeated editor layout, tooltip and icon rendering while preserving text, tables and accessible edit controls. Improve selection, find and sidebar positioning on large pages.
- **Local saves**: Ordinary body edits update the changed block and metadata, avoiding redundant whole-vault reads after IndexedDB commits. Cross-window synchronization, structural edits and atomic writes are preserved.
- In a controlled Linux Chromium test with a synthetic 5,000-block document, opening time fell from 18.45 s to 11.36 s and median typing-to-local-save time fell from 3.09 s to 1.09 s. Native desktop results and document complexity will vary.

## 0.1.15

### 中文

- 全局搜索（⌘K / Ctrl+K）可以找到缩进段落和折叠块里的正文，关键词也可以分别出现在标题和正文中。打开命中项会展开折叠目录并定位到对应段落。
- 移入废纸篓的页面及其子页不再出现在搜索结果或最近页面中；混合语言文本中的关键词会在原文中正确高亮。
- 页内查找（⌘F / Ctrl+F）支持普通表格的单元格。可以逐项跳转、替换一项或全部替换；全部替换可以一次撤销，且保留单元格格式。只读页面仍可查找，但不会被更改。

### English

- Quick Find (⌘K / Ctrl+K) now searches indented and folded content. Query words can span the page title and body. Opening a matching paragraph expands its folded ancestors and takes you to the match.
- Trashed pages and their descendants are excluded from both search and recent pages. Highlights now align with the original text in mixed-language notes.
- Find in page (⌘F / Ctrl+F) now includes simple table cells. Step through matches, replace one or replace all in a single undoable action without losing cell formatting. Read-only pages remain searchable but cannot be changed.

## 0.1.14

### 中文

- **行内公式**：支持在正文中插入和编辑 LaTeX 行内公式（输入 `$...$`、通过格式栏工具/斜杠菜单，或按 `⌘⇧E`），使用 KaTeX 渲染，完整兼容 Markdown / HTML 导出与网页发布。
- **Notion 导入公式修复**：修复 Notion 导出中以行首内联 `$$...$$` 开头的段落被误判为块级公式、未闭合 `$$` 吞并后续段落，以及公式内 `<`/`>` 与 `[x](y)` 在 Markdown 解析、HTML 清理和表格单元格中被误拆的问题。
- **富文本粘贴与纯文本粘贴**：兼容更多外部语义标签及行内/块级 CSS 样式（如 `<del>` / `<ins>` / `<kbd>` / `<mark>` 等）并避免浏览器注入无法保存的 DOM 样式；编辑器正文区域新增右键菜单（剪切、复制、粘贴、**粘贴纯文本**、全选）并支持 `⌘⇧V`（Windows/Linux 为 `Ctrl+Shift+V`）一键去除格式粘贴纯文本。
- **双语更新说明**：内置自动更新弹窗现在会根据应用当前的显示语言（简体中文 / English）自动展示对应语言的更新内容。

### English

- **Inline math equations**: Insert and edit LaTeX inline equations directly in body text (`$...$`, formatting toolbar, slash menu, or `⌘⇧E`), rendered with KaTeX and preserved across Markdown/HTML export and web publishing.
- **Notion inline-math import fixes**: Fixed Notion exports where line-leading inline `$$...$$` was misclassified as a display equation block, unclosed `$$` consumed following paragraphs, or `<`/`>` and `[x](y)` inside formulas were broken during Markdown parsing, HTML sanitization, or table cells.
- **Rich-text paste hardening & Paste as plain text**: Expanded compatibility for semantic HTML tags and inline/block styles (`<del>`, `<ins>`, `<kbd>`, `<mark>`, CSS font/decoration styles) while keeping `contentEditable` strictly synced to saved marks; added a body context menu (Cut, Copy, Paste, **Paste as plain text**, Select all) alongside `⌘⇧V` (`Ctrl+Shift+V`) for unformatted plain-text paste.
- **Bilingual update notes**: The in-app updater now automatically picks Chinese or English release notes based on the app's active language.

## 0.1.13

- Pasted tables now fill the page width properly instead of collapsing into a narrow strip on the left. Simple tables without explicit column widths auto-fit the available column width proportionally to their cell content (scrolling horizontally when there are many columns), keep column boundaries steady while typing, and preserve sibling column widths smoothly when manually resized.

## 0.1.12

- Clipboard watcher: grey ghost preview on empty paragraphs with Tab to adopt (and `⌥[` / `⌥]` to cycle recent items, `Esc` to dismiss).

- Markdown-like paste with image downloading: pasting Markdown text (including Discourse-style `![image|690x278](https://...)` images, single-line Markdown images, or text copied from a web page/chat whose HTML is plain paragraphs and auto-linked URLs) now parses the Markdown structure and downloads remote images into the note.

## 0.1.11

- MCP server: richer browsing, Markdown tables, batch edits, and database management. All tools now expose standard MCP titles and annotations (`readOnlyHint` / `destructiveHint`), MCP edits schedule remote sync when a vault is synced, and the prompt in Settings › Integrations lists all tools including page history. New tools: `notes_page_tree` (flat hierarchy outline), `notes_list_trash` (inspect deleted pages), `notes_list_todos` (aggregate open/done tasks), `notes_query_database` (filter, sort, paginate, and count groups over database rows and views), `notes_create_database`, and `notes_update_database` (add, rename, and remove columns or append options). `notes_search` supports `parent_id`, `kind`, `updated_after`/`updated_before`, and `vault: "*"` across every allowed vault; `notes_list_pages` returns `kind`, `child_count`, and database `row_order` / workspace `roots` order; `notes_edit_page` accepts an atomic `edits` batch; `notes_move_page` can move pages into a database as rows; `notes_read_attachment` reads pictures from a row's Image properties; and Markdown pipe tables can now be written as well as read.

- MCP server: a page's history. notes_page_history lists a page's earlier versions, newest first (the ones the app kept as it was written, and the one kept before each change an assistant made); notes_read_version reads one as Markdown; notes_restore_version brings the title and body back to it. The page as it is now is kept in its history first, so a restore can be taken back; the page's place, icon and properties stay. A page in the Trash is not restored, and Read only turns the restore off (the history can still be read).

- Pages are saved when the computer shuts down, restarts or logs out. Notes now runs on MyGo 0.9.2 (it was 0.8.3), whose quit handlers also run when the system ends the session; Notes writes every open vault (the ones hidden to the tray too) first thing in its quit handler, before anything slower, so a change made a moment before is on the disk when the system takes the app away. Nothing changes for a normal quit.

- Pasted code finds its own language. Code copied from a web page (a `<pre>` block that names no language), a Markdown fence with none (```` ``` ````), and code pasted into a code block that has no language yet (or is empty and plain text), are read for it: Bash (a shebang, a `$ ` prompt, `npm`/`git`/`apt` commands, `if … fi`), SQL, C++ and C, Python, Java, C#, JavaScript and TypeScript, Go, Rust, PHP, Ruby, Swift, Kotlin, JSON, HTML and XML, CSS, YAML and diffs. A language the page's markup names (`language-js`, `data-lang`) or the block was given is kept. When it is not clear — a line or two, or words that only look like code — the block stays plain text, never a guess. The paste and its language are one step of undo.

- A very tall picture can be dragged and scrolled to its top and bottom in its detail view. A picture was only draggable by the picture itself, a thin strip when it is tall and fitted, so a drag that began beside it did nothing and the picture could only be nudged; and the mouse wheel only zoomed. Now a drag anywhere on the viewer moves a picture that overflows it, a wheel or a two-finger scroll moves it down and up (and sideways) to its edges, and ⌘ (Ctrl) with the wheel, or a pinch, zooms. The picture stops at its edges instead of being dragged out of sight, and a wide picture, one that fits, or a diagram's larger view behaves as before (a wheel zooms where there is nowhere to scroll).

- Find and replace in a page. ⌘F (Ctrl+F) opens a bar at the page's top right: the words found are painted over the page, the current one apart, with "3 of 12" beside the field; Enter and ⇧Enter (or ⌘G and ⇧⌘G) step through them, scrolling to each, and one under a folded toggle opens it. Words selected in the page fill the field. Match case and Whole word are buttons on the bar. ⌥⌘F (Ctrl+H off a Mac), or the arrow at the bar's left, adds the replace row: Enter replaces the current one and moves to the next; Replace all changes every one on the page in a single step of undo. Marks (bold, a link…) stay on what is replaced, a mention stays where it is, and a page that is only read can be searched but not changed. Esc closes the bar and selects the match it was on. It searches the words of a page's lines, not its title, the cells of a table or a database's properties.

- An empty date or picture cell no longer clashes with its picker. An unset date's "Empty" hint sat over the picker's own 年/月/日 when the cell was focused and its row hovered; now the hint goes once the cell is focused, and the picker's segments read as the hint in that colour. The hint of a date and of a picture now follows the page's language (it said "Empty" in English on a Chinese page).

- Chart colours and styles. The chart's slices take a calmer palette (one lightness for every option, a softer one on the dark paper) in place of Notion's loud text colours. A chart's style in its ··· menu now has two more rings: a ring of square pixels, and a ring of dots, drawn on one lattice so each slice fills whole cells; the ring and bars stay as they were.

## 0.1.10

- Run a Bash code block in Terminal. On a Mac, a code block in Bash (or `sh`, `shell`, `zsh`, `console`) has a ▶ button beside its copy button. Pressing it asks first, in a dialog that shows the first lines of the code, and runs nothing until you press Run; Cancel is the default. The code then opens in a Terminal window, as a script in your home folder, with your own shell and PATH, so a password prompt and the output are there to read. The script is deleted when it starts. The button is not drawn in a browser or on Windows and Linux.

- Publish pages to the web, on your own Cloudflare account. Settings › Cloud turns it on (off by default: until then there is no menu entry and Notes asks no worker for anything), takes your worker's address and token, checks the connection, lists what is published and takes pages off, and copies a setup prompt for your coding agent: it deploys the worker in `share-worker/` (a Worker with a D1 database and an R2 bucket; the steps are in its DEPLOY.md), asks which account and whether to use your own domain, and hands back the address and the token. A page's ··· menu then has Publish to the web: the page and, when asked, the pages under it (a database's rows, each its own page, linked from the table and with a trail up to its parent), its pictures and files, equations typeset, Mermaid diagrams drawn. Publishing again updates a page at the same address, which reads `/title-id`; links to pages that are not published show as their names, and a report says how many. Pages are unlisted, not private: anyone with the link can read them, and they are sent with `noindex` and a policy that lets no script run. No address or account is built into Notes.

- A very tall picture fits the window in its detail view, and can be dragged to its top and bottom once zoomed in. It used to be drawn at its full height, past the window's edges, where nothing could reach it. A Mermaid diagram's larger view is the same viewer.

## 0.1.9

- Chart view for a database. A database's view can be a Chart (the layout list of its ··· menu): its rows counted by the options of a status or select property, drawn as a ring (each option's share, the total in the middle) or as bars (their counts), in the colours the status options have. The options are listed beside it with their counts and shares; pressing a slice, a bar or a line shows the rows that have that option, and each opens. Chart style and the property counted by are chosen in the same menu.
- Columns side by side, as Notion's. `/2 columns`, `/3 columns` or `/4 columns` puts empty columns where the caret is, each with a line to write in; the divider between two columns is dragged to give one more room and the other less, The lines in them read one column after another everywhere that has no side by side: Markdown, a search, an assistant over MCP, and a window narrower than about 520 px draws the columns one above another. A column left with no line goes, and so does a frame left with one column, in the same step of undo as the change that left them. The ··· and + at the frame's corner (on hover) put the lines back in one column, delete them, or add another column (up to six); columns are outlined with a dashed line and a dotted line stands between them, and a line always follows the frame, so there is a way to write below it. Dragging a line to the side of another to make columns is not in yet, and columns do not nest.
- Mermaid diagrams. `/mermaid` (or a code block whose language is Mermaid) draws the diagram under its source as you type: flowcharts, sequence, class, state and ER diagrams (the UML Mermaid can draw), Gantt, pie, mind maps and the rest of Mermaid's kinds, in the page's own fonts and colours, light or dark, redrawn when the theme changes. Press the diagram to see it larger (zoom and move about, as a picture's viewer does); the buttons on it edit the source, copy the diagram as a picture, or save it as a PNG or an SVG. A source Mermaid cannot read stays on view with what is wrong under it. It reads and writes as a ```mermaid fence in Markdown. Mermaid loads the first time a diagram is drawn, so a page without one costs nothing. Use-case, component and deployment diagrams are not something Mermaid draws.

## 0.1.8

- Paste from a web page keeps what the page had. Copied headings, links, bold and italic, lists (with their nesting and to-dos), quotes, code (with its language), rules and tables come in as the blocks they are, and the pictures are downloaded and kept with the note: the text is pasted at once and each picture takes its place as it arrives. A picture that cannot be downloaded (a host that refuses, a login, a page that is gone) stays as a link to where it is, and you are told how many. Only pictures on the open internet are asked for: not this computer, not a home or office network, and not SVG. Settings › General › Download pictures when pasting from a web page turns it off.
- MCP server: database rows. notes_fetch on a row says its database and its values ("Properties: Status: Doing; Area: Sync"), and on a database lists its properties with their options; the lists of pages carry a row's values. notes_create_page and notes_update_page take `properties`, by the property's name: a status or select takes an option's name, a date YYYY-MM-DD, an empty string clears. A wrong name, option or date refuses the whole call and writes nothing. The properties and options themselves are still edited in Notes.
- Import from Notion (File menu, and the vault menu in the sidebar). Choose the Markdown & CSV zip Notion exports (nested zips and the wrapping folder are opened); its pages are added under a new page of their own, so nothing in the vault is changed. Folders become parents, CSV files become databases (a column of days is a Date, one with a few repeated values a Select), and tables, callouts, toggles, pictures, files, to-dos, code and formulas come over, with links between pages resolved. What could not be carried over is listed on an Import report page.
- Equation block: `/equation` (or typing `$$`) makes a display equation, typeset with KaTeX once the caret leaves it; its source is plain TeX, which reads and writes as a `$$` fence in Markdown. A source KaTeX cannot read is shown as it is. KaTeX loads the first time an equation is drawn, so a page without one costs nothing.

## 0.1.7

- Connect to a remote folder is a window of the app's own, in both languages and in light and dark, and no longer cuts off its last fields. WebDAV and SMB show only the fields they need; an SMB address can be pasted as smb://server/share/folder. Test Connection reaches the folder and says what is in it (empty, a vault, other files) before anything is copied, and a refused password, a wrong folder, an unknown server or a timeout is said in words, with the error below.
- Settings › Sync: each remote vault shows when it last synced and what moved, a sync in progress, and why one failed. Sign In Again changes the user name and password without reconnecting; Disconnect asks first.
- Sync is safer. A page typed on while a sync runs is no longer written over by the sync, and a file another device wrote a moment before an upload is not replaced by it: both are left for the next sync, which merges them. A page a sync replaces or merges is first kept as it was, for 30 days. When many files are gone from one side (a share that is not mounted, an emptied folder), nothing is removed on the other; Settings › Sync offers to copy them back or remove them there too.
- SMB gives up on a server that takes the connection and never answers, instead of holding every later sync.

## 0.1.6

- Menus hung from the caret (the slash menu, a mention, the time picker) sit against the whole line and follow it as the page scrolls. A short window scrolls the menu instead of laying it over the line being typed. A block dropped under a line that holds others lands after all of them, where the drop line is drawn.
- MCP server: pictures and files. notes_fetch now lists a page's attachments; notes_read_attachment opens one (a picture comes back as an image the assistant can see, a text file as text, other files as bytes; a very large picture as its smaller preview); notes_add_attachment puts a picture or file (up to 2.5 MB) on a page. Both follow the allowed vaults and the Read only switch, and an added file is kept in the page's history.
- MCP server: an assistant can change a part of a page. notes_edit_page turns old_text into new_text within one paragraph, which stays the paragraph it was (its place, its colour, the pictures, dates and links among its words); more lines add paragraphs after it, an empty one removes it. A page with pictures, tables or links, which a whole new body would lose, can now have a word put right.
- MCP server: links between pages. A page's links are read as `[[the page's title]]` (they were empty brackets) and notes_fetch lists the pages a page links to and is linked from; `[[a title]]` or `[[a page's id]]` written in Markdown becomes a link.
- MCP server: search finds pages that have every word of the query, in any order, across bold and other marks; titles first, then the most recently changed. Its snippet is the paragraph found, cut around the words.
- MCP server: new tools. notes_move_page, notes_restore_page, notes_recent_pages; notes_create_page takes if_exists "append", which adds to the page of that title instead of making another (a daily log can be written again and again).
- MCP server: notes_fetch answers once, in words (a few lines about the page, a line of ---, its body), instead of the page twice over as JSON.
- MCP server, fixed: a line starting with bold or italic words, a decimal ("3.14 …") or a date ("2026.11.13 …") was read as a list item and lost its start; the version kept before an assistant's change dropped a paragraph's colour, alignment, fold and a picture's width; a snippet could cut a Chinese character in half; a file with a Chinese name was shown as "pdf"; pages under a page in the Trash were still found and changed. An update with nothing in it is refused.

## 0.1.5

- Date and time: `/date` (also `/time`, `/now`) opens a picker of year, month, day, hour, minute and second. Each shows its value now and can be ticked off; the box below previews what Insert writes, as plain text in place of the typed command. A Chinese page gets 2026年11月12日 16时08分21秒, an English one 2026-11-12 16:08:21. Escape leaves the command as it was.
- Menu bar tray: an icon (a template on macOS, so it follows the bar's light or dark) that shows or hides the vault windows when clicked, and a menu on a right-click with Show Notes or Hide Notes, New Page, Open Vault…, New Vault…, Open Recent, Sync Now, the MCP server (its status, turn on or off, copy the prompt, read only), Settings…, Check for Updates and Quit. Closing a window keeps Notes running in the tray, so an assistant on the MCP server still answers; "Close a window to the tray" turns that off. Settings › General › Menu bar and tray has the rest: hide the tray icon, hide the Dock icon (macOS), and a shortcut to show or hide the windows from anywhere.
- Model Context Protocol server (Settings › Integrations), off by default. It lets AI assistants search, read, create, update and trash pages in the vaults you allow, over Streamable HTTP on port 8999 (or stdio with `notes --mcp-stdio`, which forwards to the running app). Every request needs the key; "Only this computer" listens on 127.0.0.1, otherwise on every interface, for a proxy such as frp, with an optional public address. Read only turns off the changes. The settings page copies the prompt (address, key, vaults and tools), the Claude Code command and the stdio entry. Changes an assistant makes are kept in the page's history, as "Changed by an assistant".

- Export a page (page menu › Export…) as Markdown or HTML: one file, or a .zip when it has sub-pages (in folders) or pictures and files (in `assets/`, linked from the pages). The choices are remembered.
- The picture viewer zooms: a toolbar at the foot of the picture (− · % · + · fit · 1:1), the wheel or a trackpad's pinch about the pointer, + − 0 1 on the keyboard, a drag pans, and a double-click goes to 1:1.

## 0.1.4

- Typing shortcuts now work with an input method: `-`, `#`, `1.`, `[]`, `>` and the rest turned a line into a list or heading only when the space came as the Space key, which a Chinese input method does not send, so "- " stayed text. The space is now also read from the text typed. Folded lists have one too: `>>` and a space.
- Keys for the kind of a line, as Notion's: ⌘1, ⌘2, ⌘3 make a heading; ⌘⌥0 a paragraph, ⌘⌥1–3 headings, ⌘⌥4 a to-do, ⌘⌥5 a bulleted list, ⌘⌥6 a numbered list, ⌘⌥7 a toggle, ⌘⌥8 code; ⌘⇧7, ⌘⇧8, ⌘⇧9 a numbered list, a bulleted list and a to-do. They act on every line a selection reaches, and pressed again on lines already of that kind they turn them back into paragraphs. (Ctrl for ⌘ on Windows and Linux.)
- Page history thins with age instead of keeping only the newest 20: every version of the last hour, then one an hour for a day, then one a day for 30 days (up to 60 per page, and 10 MB). A long evening of edits can no longer push out yesterday's versions.
- Page history: a page was only checkpointed when you moved to another page, so editing one page and closing the window left its history empty. It is now checkpointed 20 seconds after an edit, when the window is hidden or closed, and when the history panel opens. Edits within five minutes of the last version replace it instead of adding another.

## 0.1.3

- New app icon, the amber concept: three cream lines on amber with one red dot (the macOS icon keeps Apple's template margin).
- Toggle list, as in Notion: "/toggle" (or Turn into › Toggle list) makes a line with a triangle that folds what is under it. Whether it is open is kept with the line, so it is the same for everyone who reads the page; on a page you can only read, the triangle opens it for you alone. Enter in an open toggle starts a line inside it. Folded, its lines are left out of arrow-key movement, and still written out when the page is exported or copied.
- Several selected paragraphs can be styled at once from the bar at the foot of the page: Turn into (headings, lists, toggle…), bold, italic, underline, strikethrough, code and colour, across all their words. The marks show pressed when every selected line has them, and a second press clears them.
- The sidebar is wider by default (264 px) and never narrower than its top row needs after the window buttons; its search and collapse buttons were pushed past its edge on macOS.
- First launch: with no vault yet, the window offers to create one at once. It asks for the folder (starting at Documents), then shows the location and a name ("My Notes"), both editable; New Vault makes the folder and opens it on a Welcome page. File › New Vault… opens the same form.

## 0.1.2

- Copy as image: a photo among the words came out as a blank box. The pictures are now painted on the finished image directly, with their rounded corners, instead of going through the page renderer, which could not draw a large photo in a macOS web view.
- Page outline, as in Notion: a column of short lines at a page's right edge, one for each heading (longer for a heading 1), the heading the page is at darker. Point at the lines to see the headings by name, press one to go there. It appears on pages with two or more headings that are wide enough for it, not beside the history panel or the side peek, and can be turned off in Settings › Appearance › Show the page outline.
- Dark mode: choosing Dark (or Light) in a vault now sets the whole app's appearance, so the translucent sidebar, the window buttons and the Settings and picker windows go dark with the page. Before, a vault kept in Dark under a light system showed a dark page beside a light sidebar whose light text could not be read.
- "Toggle Dark Appearance" now toggles what is shown. With the theme left to the system, the first press chose the dark the system already showed, and the second turned the page light under a still-dark sidebar with black text; the sidebar's quiet text and icons are also brighter in dark when the sidebar is translucent.
- Counts of paragraphs, backlinks and images, and the "matches" of search, were not translated.
- Page history is kept within its limits (the newest 20 versions of a page, none older than 30 days, at most 10 MB), as the app always meant it to: until now nothing ever removed a version, and every version is a whole copy of its page, so a vault only grew. Versions past the limits are removed when the vault opens and as new ones are made.
- A window no longer receives every page's history when it opens: a page's versions are read when the page is opened or its history is shown. A vault of 400 pages starts with about a seventh of the data.
- A fault in a background task (syncing, watching the folder, saving) is logged and the app goes on, instead of quitting with changes still in memory.

## 0.1.1

- Chinese and English: Settings › General › Language (Automatic, English, 简体中文). The pages, the menus and the settings change at once; Automatic follows the system's language.
- The macOS icon now has the margin of Apple's icon template (the artwork is 824 of 1024 pixels), so it is the size of other apps' icons in the Dock instead of one step larger. Windows and Linux keep the full-size icon.
- "Copy link" for pages and blocks is gone: the address it copied opened nothing outside the window.
- A vault switcher at the foot of the sidebar: switch this window to another vault, or open it in a window of its own so several vaults are open side by side. Open Folder, New Vault, Connect and the picker are in the same menu.
- Search (⌘K) takes several words, marks them in the results, cuts the line around the match, and opens the page scrolled to the line that matched.
- Selected paragraphs have a bar with Copy, Copy as image (⌘⇧C) and Delete; Copy as image is also in the paragraph menu. The picture goes to the system clipboard.
- The side rail no longer sits under the macOS window buttons when the sidebar is folded.
- Updates can come through the tvv.tw mirror (Settings › About › Update source): Automatic uses it when the system language is Chinese, and a failed or altered download falls back to GitHub.
- Notes now updates itself: it checks for a signed release once a day, shows the release notes, and installs the update when you say so. Check by hand from the app menu (Check for Updates…) or Settings › About.

## 0.1.0

- First release: a vault is a folder with one JSON file per page, kept on this computer or synced with a WebDAV folder or an SMB share. Windows and macOS windows draw their own title bar; there is a settings window, a vault picker, and a single running instance per user.
