# Using Notes

[Overview](../README.md) · [Writing](#write-and-link-notes) · [Tasks](#daily-notes-and-tasks) · [Databases](#use-notes-as-a-database) · [Shortcuts](#keyboard-shortcuts) · [Sync](#sync-share-and-export)

The examples use Polish menu labels. To change the language or appearance, open **Notes** at the top of the sidebar and choose **Język** or **Motyw**. These settings apply to the current device.

## Start a notebook

Choose **Nowa**, give the note a title, then press Enter or the keyboard’s Next key to start writing. Notes saves on this device as you type. You can work without pairing a notebook.

- **Web.** Open your Notes site in Chrome or Edge and use the install option in the address bar or browser menu. Open the installed app online once so it can cache the editor. To finish an update, close all Notes tabs and windows, then reopen online.
- **Android.** [Download the signed APK](https://github.com/ursusmeles/notes-app/releases/latest/download/Notes.apk) or [build one locally](development.md#build-android-locally). Long-press the launcher icon for a new note, a task, search or today’s note. Updates must use the same signing certificate.

An unpaired notebook lives in the app or browser profile where you created it. Export a copy before clearing site data or uninstalling the app.

## Write and link notes

Type `/` at the start of a block or after a space. Filter the menu by typing a name, then pick a result. On a phone, the formatting bar appears with the keyboard. Swipe across it for more tools.

| To do this | Try this |
| --- | --- |
| Create a child note | Type `/nowa notatka` or choose **Nowa podnotatka** in the command palette. |
| Link a page or a heading | Type `[[` and a title. Add `#` to choose a heading. You can create a missing note from the picker. |
| Add a web link | Paste a URL over a selection to keep the wording. For a preview, type a URL starting with `https://`, `http://` or `www.`, then press Space. |
| Insert a simple table or two columns | Use `/tabela` or `/kolumny`. Columns stack on narrow screens. |
| Add images or a file | Use `/galeria` or `/plik`. Tap a gallery image to open it full screen. Swipe or use the arrow keys to browse. |
| Start a checklist | Type `[]` at the start of a paragraph. Enter creates another unchecked item. |
| Insert a date | Type `@` for the picker or enter `@27.03.2027 18:30` or `@2027-03-27`. Tap the date to change or remove it. |
| Add a divider | Type `---` and press Enter. Press Backspace immediately to undo the conversion. |

Dates turn orange at **local midnight on the previous day**, whatever the scheduled time. They turn red when that time arrives. A date without a time stays orange through the end of that day and turns red at the following midnight. Dates do not send notifications.

In prose, `--` becomes an em dash and a spaced hyphen becomes an en dash. Notes also uses Polish quotation marks and keeps single-letter words with the next word. To enter code, use inline code or a fenced block. Click the language label to search by name or extension.

Tap the page icon to search for an emoji or choose a line icon. Choose **Dodaj okładkę** from the three-dot menu. Pick one of 13 offline illustrations, upload a file or search Unsplash on a connected server. Drag the preview to frame the cover and save. You can also choose Geist Sans or Geist Mono per note. Under **Kopiuj jako**, choose **Markdown** or **Zwykły tekst**. Code keeps its monospace font. **Tryb czytania** hides editing controls while checklists and toggles stay interactive. Use **Spis treści** to jump to a heading and **Statystyki** to check the length of the note.

## Find and organise notes

Open **Szukaj...** in the sidebar for recent notes. After three characters, local search matches titles and content. Type `>` to search commands. On desktop, open several tabs and use the outline at the right edge of a note with headings. Switching notes keeps recent undo history for unchanged notes during this session. Reloading clears it.

- Swipe from the left edge to open the sidebar. Swipe back to close it. Swipe across the top bar to switch notes.
- Use **Przypnij** to keep a note near the top. To move it, choose **Przenieś do…** or press and hold its row. Drop on a note to nest it, or between rows to reorder. Breadcrumbs lead back to parents.
- On desktop, right-click a row or press **Shift+F10** for its menu. Drag in the editor margin to select several blocks, then use a handle to move them. On a phone, dismiss the keyboard and hold a block to drag it.
- Swipe a note right for **Archiwizuj**. Find it under **Archiwum i szablony** and choose **Przywróć** to restore it. Swiping left reveals **Usuń**. Confirming permanently deletes the note and all descendants.
- To reuse a layout, create a template under **Archiwum i szablony**. Use the arrow beside **Nowa** to start from a template.

### Daily notes and tasks

**Notatki dzienne** shows daily notes by month, newest first. Switch to **Kalendarz** to open a date with a note. **Dodaj dzisiejszą notatkę** creates one note per local day. Once it exists, the button opens it. The breadcrumb takes you back to the list or calendar.

New daily notes need no separate **Dziennik** page. Older daily notes keep their links and locations. Notes hides the old generated container when it has no other content. In the sidebar’s **Notes** menu you can choose a parent and template or hide the daily note and task shortcuts.

**Wszystkie zadania** groups Markdown tasks and database checklists by source. Tap a group heading to fold it or the arrow to open the note. Drag a group heading to change the order, or hold it first on a touchscreen. With the keyboard, focus the grip and use Space, ↑ or ↓, then Space. The order and folded groups are saved for this notebook on this device. The sidebar order stays the same. With multiple groups, the top bar can fold or expand them together. **Zrobione** shows the completed count and toggles those tasks. Checking an item updates its source. Quick tasks from the command palette or Android shortcut go to **Zadania**.

On Android, share text or a URL to Notes and select a notebook. Notes creates **Zapisane** at the top level if needed. Text becomes a child note. A single URL becomes a rich link at the top of **Zapisane**.

## Use notes as a database

Open the parent’s three-dot menu and choose **Zamień w bazę danych**. Its direct children become entries. Each entry opens at the usual note width. Tap **Właściwości** to fold or expand fields. Notes remembers this choice for all entries of that database on this device. **Zamień w notatkę** returns to the Markdown body and preserves the database settings.

[![Atlas szlaków in light mode with trails grouped by status, dates and progress bars](images/board.png)](images/board.png)

1. Under **Opcje widoku → Właściwości bazy**, add fields such as status, date or progress.
2. Use **Ustawienia widoku → Układ** to choose a table, list, board, gallery, calendar or timeline. Each view keeps its own filters, sorting and visible properties.
3. Type `/baza` in another note and choose a source view. Changing its filters affects only this copy. Editing an entry changes the source. **Usuń z notatki** removes the embedded view.

**Lista** works without a checkbox. Add a **Pole wyboru** property to turn it into a checklist. The first list view supplies tasks to **Wszystkie zadania**. Unchecked entries appear first unless you choose another sort. In **Kolumny widoku**, set title width to **Auto** to align other fields to the right. Tables and lists can group entries. On a board, drag cards across columns or edit the subgroup field to change sections.

**Galeria** uses the note cover or first image. **Oś czasu** plots entries between two dates. **Relacja** links entries across databases in the same notebook. **Podsumowanie relacji** can count linked entries, calculate totals or averages, find minimums or maximums, and report checkbox completion. A rollup cannot use another rollup as its input.

Right-click an entry for **Duplikuj**. Use **Ctrl+click** or **Opcje widoku → Zaznacz wpisy** to change a property, duplicate, move or archive multiple entries. Select all applies to the filtered result.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl+K · Ctrl+P · Ctrl+Shift+P | Search the notebook · switch by title · find a command |
| Ctrl+F · Ctrl+H | Find in the open note · replace |
| Ctrl+A, then Ctrl+A again | Select the current block, then the editable body. The title stays separate. |
| Ctrl+Enter · Ctrl+Shift+Enter | Toggle a task · insert an item above |
| Ctrl+D · Alt+↑ or ↓ · Ctrl+Shift+Backspace | Duplicate, move or delete a block |
| Ctrl+Shift+V | Paste as plain text |
| Ctrl+L | Select the current line if the browser passes the shortcut through |
| Ctrl+Tab or Ctrl+Backquote | Cycle recent notes |

Type a bracket or quotation mark around selected text to wrap it. Hold Alt while dragging selected text to copy it.

## Sync, share and export

Use the notebook picker at the bottom of the sidebar. Under **Notesy**, choose **Dołącz kluczem** and enter the server address and invitation. See [server setup](self-hosting.md#set-up-access) to create a notebook or manage access.

Edits save locally and sync while Notes is open. If two devices change the same note offline, look for a second copy marked **kopia konfliktowa**. Compare the copies before deleting either one.

The server stores readable notes. **Udostępnij...** creates a live, read-only link on a connected notebook. Anyone with the URL can read it. Check the fields and expiry before creating a link. **Zmień link** invalidates the previous URL. Embedded views, relations and rollups stay private. A view filtered by a relation or rollup cannot be shared.

Choose **Eksportuj notes** from the notebook menu to save a readable `.notes.json` file. Treat it as private. It excludes access keys. **Importuj** opens a separate notebook locally or on a server with the owner key. The archive size limit is 64 MiB.
