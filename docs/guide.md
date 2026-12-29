# Using Notes

[Overview](../README.md) · [Android](#use-the-android-app) · [Desktop](#install-the-desktop-app) · [Writing](#write-and-link-notes) · [Finding notes](#find-and-organise-notes) · [Tasks](#daily-notes-and-tasks) · [Databases](#use-notes-as-a-database) · [Shortcuts](#keyboard-shortcuts) · [Sync](#sync-share-and-export)

To switch to English, open **Notes** at the top of the sidebar and choose **Language → English**. In the same menu, use **Theme** to change the appearance. Both settings apply to this device.

## Start a notebook

### Use the Android app

[Download the signed APK](https://github.com/ursusmeles/notes-app/releases/latest/download/Notes.apk), open it and follow the installation prompts. Tap **New** to write your first note. Press and hold the app icon for **New note**, **New task**, **Search** or **Today’s note**.

From 1.6.5, Notes checks GitHub for a stable release once a day while the app is open and online. To check now, open the sidebar and tap **Notes → Check for updates**. Tap **Download Notes** in the sidebar and confirm installation in Android. The app verifies the download and signing certificate first. GitHub receives the update request. Your notes, server address and access keys stay out of it.

Older versions need one manual download. Keep the existing app installed. If Android offers **Update**, accept it. If it offers a separate installation or reports a signing conflict, [export local notebooks](#sync-share-and-export) before switching. Reconnect synced notebooks in the new app and verify your data before removing the old one.

### Install the desktop app

1. In Microsoft Edge, open your Notes site. If you don’t have one, [run Notes on your computer](self-hosting.md#start-the-service).
2. Click the **App available** icon in the address bar and choose **Install**. If the icon is missing, open **… → More tools → Apps → Install this site as an app**.
3. Notes opens in its own window. Let it finish loading once before going offline. You can reopen it from your computer’s app launcher or from `edge://apps`.

Click **New** in the sidebar, type a title and press Enter. To move blocks, drag the grip onto a note in the sidebar or the list of subnotes. They go to the bottom. A task joins an existing checklist there. To join an existing notebook, click the notebook name at the bottom of the sidebar, then **Join with a key**. Enter the site address and invitation key and click **Join**.

Notes saves local notebooks in your Edge profile. [Export them](#sync-share-and-export) before clearing site data. To finish an update, close all Notes windows and tabs, then reopen the app online.

### Edit local Markdown files

1. In desktop Edge or Chrome, or in the Android app, open the notebook list at the bottom of the sidebar.
2. Select **Connect folder** under **Local markdown folder**. Choose an empty, private folder on this device. Anyone with access to it can read your notes.
3. Notes creates a folder for each notebook. Edit a file in any text editor, or add a new `.md` file to create a note. Keep the `notes-id` line. To rename a note, edit its title in Notes or the quoted `title` in the file.

Notes checks the folder while open and when you return. Offline edits sync with your server when you reconnect. If both copies changed, Notes compares the two edits with the last common file. It combines independent changes and keeps a recovered copy when edits overlap. If the same file was moved to two different parents, resolve the move before syncing files again. Delete notes in Notes. Missing files are recreated. Disconnecting leaves the files on your device.

On desktop and Android, Notes organises existing files into folders on the first sync. A parent note lives in `Projects/Projects.md` and its child in `Projects/Client.md`. Move a file or a whole note folder between Notes folders in the same notebook to move it in the app. Moving into or out of a database changes which entries it shows. Leave the hidden `.notes-…` files in place.

In desktop Edge or Chrome, edit database values at the top of each file. For example, change `Date: 2027-01-05` or `Done: false`. Use existing labels for tags, such as `Tags: ["Work"]`. Set a value to `null` to clear it. Notes calculates formulas and rollups.

To keep a copy, choose **Sync files** and wait for it to finish without errors. Copy the entire notebook folder, including hidden files. Notes manages `.notes.json` for layouts, formulas and note settings, and `.assets` for uploaded images and attachments. Old uploads can remain in this folder. Unsplash covers still need an internet connection.

To restore, choose **Import → Markdown folder** in the notebook list. Select the individual notebook folder, then **On this device → Import**. This creates a separate local notebook. On Android, use [Export](#sync-share-and-export) for a complete copy.

### Keep your demo notes

The [browser demo](https://try-notes.helio62.pl/) saves edits in this browser. To continue in either app, export your copy first.

1. In the demo sidebar, choose **Demo · Saved locally → Export notebook**.
2. Open the Android or desktop app. Select the notebook name at the bottom of the sidebar, choose **Import** and open the exported file.
3. Select **On this device** for a local copy or **On the server** for sync. Server imports require the [owner key](self-hosting.md#set-up-access). Choose **Import**.

**Reset sample notebook** replaces the demo in every tab of this browser.

## Write and link notes

Type `/` at the start of a block or after a space. Type part of a command name, then choose a result. On a phone, the formatting bar appears with the keyboard. Swipe across it for more tools.

| To do this | Try this |
| --- | --- |
| Create a child note | Type `/new note` and choose **New note**, or open the command palette with Ctrl+Shift+P and choose **New subnote**. |
| Link a note or heading | Type `[[` and a title. Add `#` to choose a heading. You can create a missing note from the picker. |
| Add a web link | Paste a URL over a selection to keep the wording. For a preview, type a URL starting with `https://`, `http://` or `www.`, then press Space. |
| Insert a simple table or two columns | Use `/table` for **Table** or `/columns` for **Two columns**. Columns stack on narrow screens. |
| Add images or a file | Use `/gallery` or `/file`. Tap a gallery image to open it full screen. Swipe or use the arrow keys to browse. |
| Start a checklist | Type `[]` at the start of a paragraph. Enter creates another unchecked item. |
| Insert a date | Type `@` for the picker or enter `@27.03.2027 18:30` or `@2027-03-27`. Tap the date to change or remove it. |
| Add a divider | Type `---` and press Enter. Press Backspace immediately to undo the conversion. |

Dates turn orange at **local midnight on the previous day**, whatever the scheduled time. They turn red when that time arrives. A date without a time stays orange through the end of that day and turns red at the following midnight. Dates do not send notifications.

In prose, `--` becomes an em dash and a spaced hyphen becomes an en dash. Notes also uses Polish-style quotation marks and keeps certain single-letter words with the next word. To enter code, use inline code or a fenced block. Click the language label on a code block to search by name or extension.

Type these shortcuts in a note. Press **Backspace** immediately to get the original characters back. Pasted text, URLs and code stay as written.

| Shortcuts | Result |
| --- | --- |
| `->` `<-` `<->` `=>` `<=>` `-->` `<--` | → ← ↔ ⇒ ⇔ ⟶ ⟵ |
| `>=` `<=` `!=` `~=` `+/-` | ≥ ≤ ≠ ≈ ± |
| `...` `(c)` `(r)` `(tm)` | … © ® ™ |

### Customise and read a note

Tap the icon beside the title to search for an emoji or choose a line icon. Open the note’s three-dot menu for the following options.

- **Add cover** opens **Illustrations** with 17 offline covers. Choose **File** to upload an image or **Unsplash** to search photos if your server supports it. On mobile, tap the cover to reveal **Change cover** and **Change crop**. On desktop, click the cover to replace it or hover over it to find **Change crop**. Drag the image to adjust the crop, then choose **Save** or **Cancel**.
- **Use Geist Mono** or **Use Geist Sans** changes the font for this note. Code stays in monospace.
- **Copy as** lets you choose **Markdown** or **Plain text**.
- **Reading mode** hides editing controls. Checklists and toggles stay interactive. Choose **Edit** to resume writing.
- **Outline** jumps to a heading. **Writing statistics** shows the length of the note.

## Find and organise notes

Choose **Search…** in the sidebar or press Ctrl+K to see recent notes. After three characters, local search matches titles and content. Type `>` to search commands. On desktop, use the outline at the right edge of a note with headings. Switching notes keeps recent undo history for unchanged notes during this session. Reloading clears it.

Middle-click a note to open a new desktop tab. A normal click switches to an existing tab if the note is already open. Your desktop tabs survive reloading in a narrow window.

Use browser Back and Forward to revisit notes. A bookmark like `#/note/<id>` opens the note in the current notebook. It grants no access. To give someone read-only access, use **Share**.

- Swipe from the left edge to open the sidebar. Swipe back to close it. Swipe across the top bar to switch notes.
- Use **Pin** to keep a note near the top. To move it, choose **Move to…** or press and hold its row. Drop it on a note to nest it, or between rows to reorder. Use the breadcrumbs above the title to return to a parent.
- On desktop, right-click a row or press Shift+F10 for its menu. Drag the six-dot handle or the margin close to the text to move a block. Start farther left and sweep up or down to select several blocks. Drag beside a selected block to move the selection. On a phone, dismiss the keyboard and hold a block to drag it.
- Swipe a note right for **Archive**. To bring it back, open **Archive and templates** and choose **Restore**. Swipe left for **Delete**. Confirming permanently deletes the note and all its descendants.
- To reuse a layout, create a template under **Archive and templates**. Use the arrow beside **New** to start from a template.

### Daily notes and tasks

**Daily notes** groups notes by month, newest first. Choose **Add today’s note** to create one for the current local date. Once it exists, the button changes to **Open today’s note**. Switch to **Calendar** to open a note by date. The breadcrumb takes you back to the list or calendar.

Use **Notes → Daily note settings…** to choose a parent and template. You can also hide **Daily notes** or **All tasks** in the **Notes** menu. Older daily notes keep their links and locations. Notes hides the old **Journal** page if it contains nothing else.

**All tasks** groups Markdown tasks and database checklists by source note. Checking an item updates its source. Quick tasks from the command palette or the Android shortcut go to **Tasks**.

- Tap a group heading to collapse or expand it. Use the arrow to open the source note.
- With multiple groups, use **Collapse all** or **Expand all** in the top bar. **Done** shows the completed count and lets you show or hide completed tasks.
- Drag a group heading to reorder groups. On a touchscreen, press and hold first. With a keyboard, focus the handle, press Space, move with ↑ or ↓ and press Space again. Notes remembers the order and collapsed groups for this notebook on this device. The sidebar order stays the same.

On Android, share text or a URL to Notes and select a notebook. Notes creates a top-level note called **Saved** if needed. Text becomes a child note. A single URL becomes a rich link at the top of **Saved**.

## Use notes as a database

Open the parent note’s three-dot menu and choose **Turn into a database**. Its direct children become entries. Each entry opens as a regular note. Tap **Properties** to collapse or expand its fields. Notes remembers this choice for all entries in that database on this device. **Turn into a note** returns to the Markdown body and preserves the database settings.

[![Trail atlas in Board view, with trails grouped by status and cards showing dates and progress](images/board.png)](images/board.png)

1. Open **View options → Database properties** to add fields such as **Status**, **Date** or **Progress**.
2. Open **View options → View settings → Layout** and choose **Table**, **List**, **Board**, **Gallery**, **Calendar** or **Timeline**. Each view keeps its own filters, sorting and visible properties.
3. To show a view in another note, type `/linked`, choose **Link database view** and select the source view. Changing filters affects only this copy. Editing an entry changes the source. **Remove from note** removes the embedded view.

To add an entry in place, tap **+** in a board column, on a calendar day or in a linked view. In **Timeline**, tap a date in the top row. Type a title and press **Enter** or **Done**. Leaving the field also saves a nonempty title. Press **Esc** or leave the title blank to cancel. Use **New** in the main toolbar to open a full note.

Swipe sideways or drag the bar below a wide view to see more columns. With the bar focused, use the arrow keys to scroll or **Home** and **End** to jump to either edge.

**List** works without a checkbox. Add a **Checkbox field** property to turn it into a checklist. The first list view supplies tasks to **All tasks**. Unchecked entries appear first unless you choose another sort. In **View settings → View columns**, set the width of **Title** to **Auto** to align other fields to the right.

**Table** and **List** can group entries. In **Board**, drag cards across columns or edit the subgroup field to change sections. **Gallery** uses the note cover or first image. **Timeline** plots entries between two dates.

In **Board**, **Gallery** and **Calendar**, tick or clear checkboxes on a card. It turns grey when every visible checkbox is ticked. Deleting an open entry takes you back to its database.

Entries without a date appear under **Unscheduled**. Drag one onto a day to set the date. On a phone, press and hold its grip and drag it to the week strip.

**Relation** links entries across databases in the same notebook. **Rollup** can count linked entries, calculate totals or averages, find minimums or maximums, and report checkbox completion. A rollup cannot use another rollup as its input.

Right-click an entry and choose **Duplicate** to copy it. Use Ctrl+click or **View options → Select entries** to change a property, duplicate, move or archive multiple entries. **Select all** applies to the filtered result.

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

## Publish website copy

For a [connected website](websites.md), open a synced note without children or a database and choose **⋯ → Publish to website…**. Enter the site address, review the import and choose whether to publish automatically.

Each page or language gets a row. Edit the text in the note and the metadata in its properties. Keep the order and types of the text blocks. With automatic publishing on, changes go public 30 seconds after the last synced edit. Open the same menu to check for errors, pause updates or publish now.

### Compare website copy

Choose **⋯ → Publish to website… → Check for changes**. **Up to date** means the synced copy matched the website at the time shown. Otherwise, compare the two versions, tick only the changes you want and choose **Pull from website**. Unselected text stays in Notes.

Website-only articles arrive as drafts. Nothing is deleted. If either version changes during review, check again.

### Add a blog post

In a [connected blog](websites.md#blog-posts), choose **New**. Write the title and article, choose a language and tick **Publish** when ready. Each language has its own row. You can leave the intro, date, slug and cover blank.

With automatic updates on, checked posts publish after sync. Untick **Publish** to take a post down. Use **⋯ → Publish to website…** to see published links, errors and manual publishing options.

## Sync, share and export

Open the notebook picker at the bottom of the sidebar. In **Notebooks**, choose **Join with a key** and enter the server’s HTTPS address and invitation key. See [server setup](self-hosting.md#set-up-access) to create a notebook or manage access.

Edits save locally and sync while Notes is open. To edit together, update the server and each app to 1.7 or later. Open the notebook picker, choose **⋯** beside a connected notebook and enable **Live collaboration** on each device. You can enter a display name. Other people in the same note can see your name, cursor and selection while you have it open.

You can keep working offline. When you reconnect, Notes combines independent edits to text, tasks and database fields. If two people rewrite the same passage or change a property to conflicting values, look for a conflict copy at the top level. Compare it with the original before deleting either one.

Choose **⋯ → Version history** on a synced note to preview previous saves from the server. **Restore as copy** creates a separate note at the top level. It leaves the original and its children in place. History is limited and permanent deletion removes it.

The server can read synced notes. On a connected notebook, **Share…** creates a live, read-only link. Anyone with the URL can read it. Check the fields and expiry before creating a link. **Change link** invalidates the previous URL. Embedded views, relations and rollups stay private. A view filtered by a relation or rollup cannot be shared.

Choose **Export notebook** from the notebook menu to save a readable `.notes.json` file. Treat it as private. It excludes access keys. **Import** opens a separate notebook locally or on a server with the owner key. The archive size limit is 64 MiB.
