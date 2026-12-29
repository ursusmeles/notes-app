# Changelog

[Notes](README.md) · [User guide](docs/guide.md)

## 1.7.2 · 29 December 2026

- Use **Check for changes** to compare connected pages and blog posts with the website. Select the differences you want and choose **Pull from website**.
- New blog posts arrive as unpublished drafts. Existing drafts and Notes-only posts stay untouched.

## 1.7.1 · 27 December 2026

- Typing in long notes, searching large notebooks and updating All tasks take less work. The sidebar has more space below the header and above search.
- Undo a paste separately from earlier typing. Markdown pasted into inline code stays literal.
- New checklist items respect the completed-last setting. Pressing Enter at the start of a completed task keeps its checkmark with its text.
- A local edit that removes a collaborator’s addition now saves immediately after typing stops. Adding paragraphs around someone’s work preserves their caret and undo history when the intervening blocks can be identified.
- Sharing and publishing wait for pending changes to sync. Editing unrelated notes skips website refreshes.

## 1.7.0 · 27 December 2026

- Turn on **Live collaboration** in a connected notebook to see other editors’ cursors, selections and changes. Undo applies to your own edits.
- Notes merges independent offline edits to text, tasks and database properties. Repeated saves reuse a conflict copy while it remains untouched.
- Preview earlier saves in **Version history** and restore a copy without changing the original.
- Edit the same Markdown file in another app. Notes compares both versions with the last common file.
- Connect a [website or blog](docs/websites.md), review imported pages and choose when to publish.
- The mobile sidebar opens without highlighting the Notes menu. Press Tab to reach it.

## 1.6.8 · 21 December 2026 (Web) · 27 December 2026 (Android)

- Numbered lists keep the number and period together, with text aligned across all rows.
- Checklists created from numbered lists now show all four task options and remember their settings.
- Type `->` for →, `!=` for ≠ or `(tm)` for ™. Press Backspace straight away to undo a [shortcut](docs/guide.md).
- Notes asks the browser to turn off spelling underlines and autocorrect.
- Web users can [import and publish website copy](docs/websites.md) from a database in a synced notebook.
- [Blog databases](docs/guide.md#add-a-blog-post) let you write a new post and publish each language separately with a checkbox.

## 1.6.7 · 20 December 2026 · Web and Android

- Deleting an open database entry takes you back to its database. Tick checkboxes directly on Board and Gallery cards.
- Swipe from the left edge to open the sidebar over a database. Swiping inside a wide view still scrolls it.
- Tabbed dialogs resize smoothly. On mobile, the tabs stay in place as you switch.
- Four new winter illustrations are available offline. Adjust the crop on the note itself.

## 1.6.6 · 18 December 2026 · Web and Android

- Drag the horizontal scrollbar in wide database views with a mouse or finger. Board and timeline scrolling is smoother.
- Name new entries directly in a board column, calendar day, timeline or linked view. Press Enter or Done to save without leaving the view.
- On mobile, tap a cover to reveal the change and crop buttons. Tap again or outside the cover to hide them.

## 1.6.5 · 18 December 2026 · Android and server

- Android checks GitHub Releases once a day while you use Notes. Tap **Notes → Check for updates** in the sidebar to check sooner. Downloads start only when you tap the update.
- The sync server no longer distributes APKs. Install [1.6.5](https://github.com/ursusmeles/notes-app/releases/tag/v1.6.5) manually to switch to GitHub updates.

## 1.6.4 · 18 December 2026 · Web and Android

- The [Android app](https://github.com/ursusmeles/notes-app/releases/tag/v1.6.4) can sync local Markdown files, check off tasks on calendar cards and reposition covers in place.
- On desktop, edit dates, checkboxes, tags and other database fields in [local Markdown files](docs/guide.md#edit-local-markdown-files). Existing folders update on the next sync.
- Restore a notebook from its folder in Edge or Chrome. The folder includes database views, formulas, note settings, uploaded images and attachments.

## 1.6.3 · 18 December 2026 · Web

- Tick or clear checkboxes directly on calendar cards. Cards turn grey when all visible boxes are checked.
- Click a cover to change it, or choose **Change crop** to drag the image into position on the note.

## 1.6.2 · 18 December 2026 · Web

- [Local Markdown folders](docs/guide.md#edit-local-markdown-files) follow nested notes. Move files or folders within a notebook to rearrange notes in the app.

## 1.6.1 · 18 December 2026 · Web

- Dropped tasks join the last checklist even when either list has custom settings. The destination keeps its own settings.
- The notebook picker now shows **Local markdown folder** without a file count.

## 1.6.0 · 18 December 2026 · Web and Android

- [Connect a Markdown folder](docs/guide.md#edit-local-markdown-files) on desktop or Android. Edit notes in either app or any text editor. The demo stays in the browser.
- Drop blocks onto a subnote or a sidebar note to append them. Tasks, bullets and numbered items continue a matching list.
- Covers have a small gap below the toolbar.

## 1.5.6 · 16 December 2026 · Web and Android

- The demo menu and **Getting started** link to the Android APK, self-hosting guide and GitHub. Both explain how to keep your demo notebook.
- On the web, bookmark a note by its URL and use Back and Forward to revisit it. The browser tab shows the note title.
- Opening a note already in a desktop tab switches to it. Reloading at phone width preserves the desktop workspace.
- Calendar shows **Unscheduled** entries. Drag a card onto a day to set its date.

## 1.5.5 · 15 December 2026 · Web

- Drag a block by its handle or anywhere in the margin close to the text. Start farther left to select several blocks.
- Smaller, quieter handles follow the nearest list item as you move between rows.

## 1.5.5 · 13 December 2026 · Web and Android

- The cover picker includes 13 offline illustrations. Choose a scene, adjust the crop and save. Covers travel with the notebook.
- Enter your own HTTPS server when creating, joining or importing a notebook.
- First public release of the source, self-hosting instructions and [signed Android app](https://github.com/ursusmeles/notes-app/releases/tag/v1.5.5).

Earlier versions are listed below for context.

## 1.5.4 · 13 December 2026 · Web and Android

- The sidebar follows your swipe and settles according to release speed and remaining distance.
- On touchscreens, changing database settings and browsing pickers keeps the keyboard closed until you tap a field. View settings tabs stay in place, and the mobile view switcher uses the same chevron as **Nowa**.

## 1.5.3 · 13 December 2026 · Web and Android

- **Notatki dzienne** replaces the Today shortcut. Browse daily notes by month or calendar and open or create today’s note. Existing entries keep their links. New ones no longer need a Journal page.
- Drag pages in **Wszystkie zadania** to reorder them. Each notebook remembers the order and which groups are folded on this device.

## 1.5.2 · 13 December 2026 · Web

- **Lista** works without a checkbox. New journals use this view and show the newest days first.
- Database entries use standard note margins. Folding properties applies to every entry in the database on this device.
- **Wszystkie zadania** has tighter rows, folding by note or all at once, and a **Zrobione** count in place of the eye. Quick capture stays in the command palette and Android shortcut.
- The note menu groups copy formats under **Kopiuj jako**. Use `/nowa notatka` and `/plik` for subnotes and files.

## 1.5.1 · 13 December 2026 · Web

- Nested notes keep the current page visible until the next note is ready. Enter opens a child note and Space starts reordering.
- Dialogs fade out without flashing. The emoji picker opens before its search index finishes loading.

## 1.5.0 · 12 December 2026

- **Writing** now includes find and replace, heading links, backlinks, tables, columns, image galleries and file blocks. Type `@` to add a date or time.
- **Search** can run commands and switch notes by title. Switching notes keeps recent undo history for the session.
- **Daily notes and tasks** are available from the sidebar. Android gained home screen shortcuts.
- **Databases** gained embedded views, galleries, timelines, grouping and bulk edits. New fields support relations, rollups and progress.
- **Offline storage** in the browser moved to IndexedDB. After the first sync, compatible clients exchange only changes. Older clients see galleries and timelines as tables.

## 11 December 2026

| Version | Changes |
| --- | --- |
| 1.4.4 | Choose which properties appear on calendar cards directly from the calendar. |
| 1.4.3 | Choose the fields on Kanban cards and the decimal precision for rounding formulas up. |
| 1.4.2 | Database columns gained summaries and more width options. |
| 1.4.1 | Desktop tabs reopen when you return to Notes. |
| 1.4.0 | Desktop tabs, note templates and file attachments. |
| 1.3.2 | Notes opens the first pinned or top-level note. Rich links keep custom labels. |
| 1.3.1 | Fixed dragging across toggles and callouts. Labelled links gained favicons. |
| 1.3.0 | Added English alongside Polish and a language switch in settings. |
| 1.2.2 | Right-click individual editor elements on desktop. |
| 1.2.1 | Set a minimum width for database columns on phones. |

## 10 December 2026

| Version | Changes |
| --- | --- |
| 1.2.0 | Share a live, read-only link to a note or database view. |
| 1.1.1 | Updated the app icon and fixed deletion around callouts and page links. |
| 1.1.0 | Callouts, links between notes and database formulas. |
| 1.0.3 | Adjusted row spacing in the archive. |
| 1.0.2 | Archive entries can collapse. Database rows take less space. |
| 1.0.1 | Reduced the work needed to switch notes. |
| 1.0.0 | Import and export notebooks. Owners can manage devices and rotate invitations. |
| 0.16.9 | Drag sideways from the editor margin to move a block, or vertically to select several. |
| 0.16.8 | Extended block controls into the margin and added the app version to the interface. |
| 0.16.7 | Select multiple blocks on desktop. |
| 0.16.6 | Restored Quick Capture in the Android share menu. |
| 0.16.5 | Removed Quick Capture from the Android share menu. |
| 0.16.4 | Android updates switched to signed release builds using the existing key. |
| 0.16.3 | Removed the tooltip over the desktop block handle. |
| 0.16.2 | Made block handles easier to reach from the margin. |
| 0.16.1 | Updated desktop formatting commands and the installed web app icon. |
| 0.16.0 | Calendar view for databases. |
| 0.15.0 | Desktop slash commands, floating formatting controls and block handles. List titles size automatically. |
| 0.14.0 | Offline search, Android Quick Capture and the compact **Lista** view with unchecked tasks first. |

## 9 December 2026

| Version | Changes |
| --- | --- |
| 0.13.0 | Note covers from uploads or Unsplash, plus desktop context menus for notes. |
| 0.12.5 | Restricted server notebook creation to the owner. |
| 0.12.4 | Move items between lists and change their nesting level. |
| 0.12.3 | Drag individual Markdown list items to reorder them. |
| 0.12.2 | Adjusted heading spacing and the animation when dragging blocks. |
| 0.12.1 | Press and hold a block to move it. |
| 0.12.0 | Light and system themes, block quotes and horizontal dividers. |
| 0.11.1 | Updated sync feedback and added archive and delete actions to the note menu. |
| 0.11.0 | Join a shared notebook with an invitation key. |
| 0.10.1 | Collapse sidebar branches, reorder columns and adjust their widths. |
| 0.10.0 | Table and Kanban views for child notes, with properties, filters and sorting. |
| 0.9.0 | Paired Android devices can install updates from Notes. |
| 0.8.0 | Browser installation on Windows, image blocks and syntax highlighting. |
| 0.7.0 | Self-hosted HTTPS sync with separate pairing for each device. |
| 0.6.5 | Breadcrumbs for nested notes and a themed Android icon. |
| 0.6.4 | Choose Geist Sans or Geist Mono per note. |
| 0.6.3 | Offline emoji search and a fix for the Android formatting bar. |
| 0.6.2 | Fixed drawer motion and adjusted spacing in notes and sidebar rows. |
| 0.6.1 | Type `[]` to start a checklist. New items start unchecked. |
| 0.6.0 | Moved the archive to the bottom of the sidebar and added restore and delete gestures. |
| 0.5.0 | Swipe to archive or delete notes. Deleting a parent also removes its children. |
| 0.4.0 | Swipe to open or close the drawer. Press Space after a URL for a rich preview. |
| 0.3.0 | First recorded Android build. Offline Markdown editing in Polish, nested notes, icons and link previews. |
