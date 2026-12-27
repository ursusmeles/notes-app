# Development

[Overview](../README.md) · [Contributor instructions](../AGENTS.md) · [User guide](guide.md) · [Self-hosting](self-hosting.md)

## Run locally

Use Node.js 24 to match the Docker image. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite. You can edit local notebooks without a server. Vite serves the UI only. To try the production web app, offline cache and API together, run the following in a separate terminal.

```sh
npm run build
node server/notes.mjs
```

The server defaults to `http://127.0.0.1:8787` and stores data in `./data`. Use a separate browser profile for test data. Pairing requires an [HTTPS origin](self-hosting.md). For web sync, serve the frontend and API on the same HTTPS origin. Android accepts a server address in the notebook picker.

## Editable demo

Run `npm run build:demo` then `node scripts/serve-demo.mjs` and open <http://127.0.0.1:4174>. Run `npm run test:demo` after building to exercise the sample notebook in Chromium. Set `NOTES_CHROME` to an installed Chromium executable if needed.

Serve `dist-demo/` at the root of its own HTTPS origin. The demo has no sync API. It creates a local copy of the [sample notebook](../src/demo/sample.ts) on the first visit. Later deployments leave edits intact. **Demo · Saved locally** in the sidebar opens export and reset. Reset replaces this browser’s demo copy after confirmation.

To use the existing Notes HTTP listener, put the public demo build in `dist-demo/` alongside `dist/` and set `NOTES_DEMO_HOST` to a separate hostname such as `demo.example.org`. Forward the demo hostname in the HTTP Host header. The static handler only serves the demo files and rejects API requests. Leave this variable unset for a regular installation.

## Choose checks

| Command | Coverage |
| --- | --- |
| `npm test` | Server, sync compatibility, SQLite adapter, offline shell and design tokens |
| `npm run build` | Strict TypeScript checks and a production Vite build in `dist/` |
| `npm run test:live` | After building, test the WebSocket server and two separate Chromium profiles on loopback |
| `npm run test:browser` | All Chromium scenarios |
| `npm run test:browser -- spacing layouts` | Only the named scenarios |
| `npm run test:performance` | After building, measure [startup and long-note typing](performance.md) |
| `node scripts/serverPerformance.mjs` | Time an edit and a second device reading it from a disposable SQLite server |

Install Chromium once with `npx playwright install chromium` or set `NOTES_CHROME` to an existing Chromium executable. The [browser runner](../scripts/browser-tests.cjs) starts Vite on loopback and uses disposable profiles, synthetic notebooks and blocked external requests. Use the [scenario map](../AGENTS.md#find-a-change-and-its-tests) and check the output for the expected cases. The runner discovers files ending in `.browser.cjs` and fails on unknown names.

```sh
NOTES_PREVIEWS=artifacts/previews npm run test:browser -- layouts linked
```

Browser timings depend on the machine. Check Android keyboard, gestures, shares and installation on a device when those paths change. The SQLite test replaces the native bridge.

## Live editing

The authenticated WebSocket carries presence and revision notifications. Content still goes through sync v4. A missed notification is recovered by the next poll. The server advertises `collaborationProtocol: 1`. New clients include a random installation ID. Receipts and previous versions are scoped to a notebook and committed in the same SQLite transaction as the change.

[Merge rules](../shared/mergeNotes.mjs) compare both edits with a common version, including database fields and collections keyed by ID. The server uses [Yjs](../shared/mergeConcurrent.mjs) for simultaneous plain-text insertions at the same offset. Markdown remains the persisted document. Missing ancestors and ambiguous replacements produce a separate copy. [Editor transactions](../src/liveEditor.tsx) map selections through incoming changes and exclude those changes from local undo.

## Find the code

- [NotesApp](../src/NotesApp.tsx) coordinates React screens. [NoteEditor](../src/NoteEditor.tsx) connects Milkdown and ProseMirror to the document. [DatabaseView](../src/DatabaseView.tsx) renders database layouts.
- [noteModel](../src/noteModel.ts) defines hierarchy and archive membership. [notes](../src/notes.ts) manages Android SQLite and delegates browser storage to [browserStore](../src/browserStore.ts). Hydrate partial headers before editing note bodies. The search index is disposable.
- [sync](../src/sync.ts) sends locally recorded changes. Keep the field order in its fingerprint aligned with [server validation](../server/store.mjs). Check [shared](../shared/) validators, imports and public views when adding fields. Test old clients with [legacyDatabase.test.mjs](../server/legacyDatabase.test.mjs).
- [tokens.css](../src/tokens.css) defines colors, typography, spacing and motion. To refresh the offline emoji catalog, run `node scripts/update-emoji-data.mjs`. It downloads the pinned Unicode and CLDR data.

### Editor spacing

In [prose.css](../src/prose.css), the incoming block owns the top gap. The first visible block starts flush. Keep internal padding in the component stylesheet. The body starts 20 px below the title or 32 px below subnote cards at the default text size.

| Transition | Default gap |
| --- | ---: |
| List rows and nested list starts | 4 px |
| Heading to text, introduction to list, consecutive files or link cards | 8 px |
| Paragraphs, code blocks and consecutive headings | 12 px |
| After lists, around quotes and callouts | 16 px |
| Tables, columns, images, galleries and embedded databases | 20 px |
| Either side of a divider, measured to the visible line | 24 px |
| Before H1, H2, H3 or smaller headings, including toggles | 40, 32, 24 or 20 px |

Quotes, callouts, list items and table cells use a tighter internal scale. Columns keep the standard text width and stack below 560 px of available width. Run `npm run test:browser -- spacing` after changing block relationships.

## Build Android locally

Install JDK 21 and Android SDK Platform 36. Set `JAVA_HOME` and `ANDROID_HOME`. After `npm ci`, sync the web bundle and plugins before running the included Gradle wrapper.

```sh
npm run android:sync
(cd android && ./gradlew assembleDebug)
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. An in-place update needs the original signing certificate. A debug keystore generated on another machine produces a different signature.

## Release

Keep the versions in `package.json`, `package-lock.json` and `android/app/build.gradle` aligned. Increment `versionCode` for each APK. Run `npm run android:sync` and then `(cd android && ./gradlew assembleRelease)`. The unsigned file is in `android/app/build/outputs/apk/release/`. Sign it using Android Build Tools and your own keystore outside the checkout. Verify with `apksigner verify --verbose Notes.apk`.

The public app ID is `pl.helio62.notes`. Android requires a matching certificate to update an installed package. For an independent build that can coexist with the public app, change the application ID in Gradle and Capacitor and update the launcher shortcut targets. Back up your signing key securely.

Publish the signed file as `Notes.apk` alongside `Notes.apk.sha256` on a stable GitHub release tagged `vMAJOR.MINOR.PATCH`. Mark it latest when the assets are ready. The Android updater compares numeric tag components and uses the APK size and SHA-256 digest from GitHub. It also checks the downloaded package name, version name, increasing version code and installed signing certificate before opening the Android installer.

The [release client](../android/app/src/main/java/pl/helio62/notes/GitHubRelease.java) points to the official repository. Independent distributors should set their own repository before building. Web and sync deployments follow the [self-hosting instructions](self-hosting.md).
