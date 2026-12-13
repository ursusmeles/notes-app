# Notes

**Free and open source** Markdown notebook for Android and the web, by [ursusmeles](https://github.com/ursusmeles) at Helio62. Write, search and organise notes offline in English or Polish. Sync is optional and runs on a server you host.

**[Try Notes in your browser](https://try-notes.helio62.pl/)** · **[Download the Android APK](https://github.com/ursusmeles/notes-app/releases/latest/download/Notes.apk)** · [Self-hosting instructions](docs/self-hosting.md) · [User guide](docs/guide.md) · [Changelog](CHANGELOG.md)

The demo opens your own editable copy of *Light in the Tatras*. Changes stay in this browser. Choose **Demo · Saved locally** in the sidebar to export your copy or reset it.

![Notes in dark and light mode](docs/images/cover.jpg)

## Install

- **Android** — Download the signed APK above, open it on your phone and follow the Android installation prompts. You can start writing immediately. [Release notes and SHA-256 checksum](https://github.com/ursusmeles/notes-app/releases/latest)
- **Web and sync** — [Run the Docker Compose service](docs/self-hosting.md) and open your HTTPS site. The service stores synced notes in SQLite and can read their contents.

## Inside a notebook

This trip plan has a checklist, a link to another note and a list of places to photograph. Each place opens as a note. You can also see the same collection on a [Kanban board](docs/images/board.png), grouped by status.

[![Desktop editor with nested notes, tabs, a dated checklist and a filtered view of the hiking notebook](docs/images/editor.jpg)](docs/images/editor.jpg)

<details>
<summary>Mobile screenshots · Gallery, tasks and search</summary>

<p>
  <a href="docs/images/gallery.jpg"><img src="docs/images/gallery.jpg" width="32%" alt="Gallery of six trails with illustrated covers, dates and status"></a>
  <a href="docs/images/tasks.png"><img src="docs/images/tasks.png" width="32%" alt="Open tasks grouped by their source notes"></a>
  <a href="docs/images/search.jpg"><img src="docs/images/search.jpg" width="32%" alt="Local results for światło with matches highlighted in titles and text"></a>
</p>

</details>

## Try it locally

From the repository root, run `npm ci` and then `npm run dev` with Node.js 24. Open the local address shown in the terminal. In a new note, type `/` to choose a block or `[[` to link another note.

[Development](docs/development.md) · [MIT license](LICENSE) · [Third-party notices](public/licenses/)
