# Notes

The React and TypeScript app runs as a Vite PWA and inside Capacitor on Android. Editing must work without a server.

See the [user guide](docs/guide.md) for behavior, [development guide](docs/development.md) for setup and [self-hosting guide](docs/self-hosting.md) for server operations.

## Start here

- Use Node 24 to match Docker. Run `npm ci` for a fresh checkout and `npm run dev` for Vite.
- `src/NotesApp.tsx` coordinates notebooks, navigation and editing. Follow existing feature modules for new behavior. Keep the web path usable without native plugins.
- [User-facing changes](CHANGELOG.md) belong under their version. Keep the README short, put workflows in the user guide and keep contributor details here or in the development guide.
- Keep Polish source strings in `t(...)` and add translations to `src/english.ts` or a feature dictionary registered in `src/language.ts`. Android strings live in `android/app/src/main/res/{values,values-en}/strings.xml`.
- Reuse the OKLCH colors and motion in `src/tokens.css` and block spacing in `src/prose.css`. Check narrow touch layouts as well as desktop.

## Find a change and its tests

Paths below start in `src/`. Pick the relevant scenarios from the last column for `npm run test:browser -- <names>`.

| Area | Start with | Browser scenarios |
| --- | --- | --- |
| Editor input, IME and formatting | `editorInput.ts`, `editorKeyboard.ts`, `typing.ts`, `EditorToolbar.tsx` | `editorInput` `typing` `dockAndToggle` |
| Blocks and Markdown | `editorMarkdown.ts`, `editing.ts`, `writingBlocks.ts`, `dateMentions.ts`, `mediaFiles.ts` | `editing` `blocks` `dates` `media` `markdownWriting` |
| Note tree, gestures and tabs | `NotesTree.tsx`, `useDrawerSwipe.ts`, `useNotebookTabs.ts` | `dragLanding` `journey` `tabPositions` `sidebarSpacing` |
| Dialogs and nested navigation | `ui.tsx`, `styles.css`, `NotesApp.tsx`, `pageTransition.ts` | `motion` `pickerTabs` `journey` |
| Offline search, tasks and daily notes | `searchIndex.ts`, `indexMarkdown.ts`, `AllTasks.tsx`, `DailyNotes.tsx`, `dailyModel.ts` | `warmIndex` `searchScale` `mobileSearch` `filteredTasks` `notebook` `lists` `daily` |
| Database edits and rendering | `DatabaseView.tsx`, `DatabaseCard.tsx`, `DatabaseSettings.tsx`, `EntryActions.tsx` | `databaseViews` `quickEntry` `cardActions` `lists` `layouts` `linked` `relations` |
| Persistence and sync | `notes.ts`, `draft.ts`, `sync.ts`, `useNotebookSync.ts` | `concurrentEdits` `migrationRetry` `localSync` `failureRecovery` |

## Protect offline data

- Route writes through `src/notes.ts`. Keep notebook locks and storage keys scoped to the notebook, including the legacy default key. Browser storage uses IndexedDB in `src/browserStore.ts`. Android uses SQLite.
- Header-only reads return `partial` notes with empty Markdown. Call `hydrate` before editing or copying bodies. Preserve dirty IDs and checkpoints across migrations and retries.
- Daily notes use stable `notes-day-YYYY-MM-DD` IDs. Derive dates from IDs even after renames or moves. Keep legacy journal records intact. `libraryHeaders` reads the old parent body to check for user content.
- Keep notebook content out of the service worker cache. `vite.config.ts` builds the offline asset list and `src/service-worker.js` bypasses API and public share requests. Search caches can be rebuilt from note bodies.
- Keep the order and presence of fields in `src/sync.ts` fingerprints aligned with `server/store.mjs`. Hashes determine whether an edit conflicts. Preserve edits made during an in-flight sync.
- For 1.7 sync changes, build and run `npm run test:live` with local Chromium. Keep WebSocket presence and revision signals scoped to the authorized notebook. Writes, history, merge bases and receipts belong to the same SQLite transaction. Preserve client checkpoints when edits occur in flight.
- Notes 1.5 negotiates sync v4 when the server advertises `deltaProtocol: 1`. The first v4 exchange requests revision `-1` to replace old projections. Later deltas omit unchanged rows and identify deletions in `removed`.
- Android 1.4 uses v3. `server/legacyDatabase.mjs` hides relation, rollup and progress fields and maps gallery and timeline to tables on the wire. Retain the full database on disk and restore hidden data when merging older edits. Test both directions in `server/legacyDatabase.test.mjs`.

## Editor and databases

- `src/NoteEditor.tsx` wires Milkdown and ProseMirror. Use transactions so selection and undo work. Check Markdown round trips after reload, paste, Android IME input and literal code. Keep checklists and toggles interactive in local reading mode.
- A database note owns the schema and views. Its direct children are entries. Use `readDatabaseData`, `encodeDatabaseData` and the mutation helpers in `src/notes.ts`. An entry may also own a database. Formula fields are stored as numbers with formula metadata.
- Keep **Lista** compact. Keep the title on the left and visible fields on the right. Never create a checkbox automatically. With an existing checkbox, put it before the title and show unchecked entries first unless the user has set a sort. Creation belongs in the toolbar.
- In `src/LinkedDatabase.tsx`, entry edits update the source database. The host Markdown stores a source reference and its own layout via `src/linkedView.ts`.
- For schema changes check `src/databaseModel.ts`, `shared/databaseRows.mjs`, archive and linked-view validation in `shared/notebookArchive.mjs`, and matching `.d.mts` declarations.
- Public shares have a separate read-only renderer. Check `server/noteShares.mjs` and `shared/shareView.mjs` for disclosure risks. Keep linked layouts, relations and rollups private.

## Verify the change

- Use `node_modules/.bin/tsc --noEmit` for types. `npm run build` also builds the production app and offline worker.
- `npm test` runs `scripts/*.test.mjs` and `server/*.test.mjs`. Target individual files with `node --test` during iteration. Run the broader suite for storage, sync and shared format changes.
- For UI work, run matching Playwright scenarios, e.g. `npm run test:browser -- editing spacing`. Set `NOTES_CHROME` to a Chromium executable if needed. The runner discovers `scripts/*.browser.cjs` and rejects unknown scenario names. See [performance checks](docs/performance.md) for the long-note and sync benchmarks.
- Browser emulation cannot verify the Android keyboard, native storage or system intents. Report which platforms you actually tested.

## Builds and publishing

- Build the web bundle with `npm run build`. Use `npm run android:sync` before Gradle. See [release instructions](docs/development.md#release).
- Keep signing keys, owner and device keys, service credentials, deployment addresses and user data out of source, logs, screenshots and fixtures.
- The web app defaults to its own HTTPS origin. Android uses the address entered by the user. Preserve offline use without an account or a server.
