# Performance and writing audit

This review compares 1.7.0 (`57969ec`) with 1.7.1. All measurements use generated notes, fresh browser profiles and a temporary server database. They describe this workload on one machine. Use the same Chromium binary and avoid concurrent builds when comparing revisions.

## Results

The largest improvement was the reduction in long typing stalls. Startup changed by about 3%, too little to distinguish confidently from run-to-run variation.

| Median of three runs | Desktop 1.7.0 | Desktop 1.7.1 | Touch 1.7.0 | Touch 1.7.1 |
| --- | ---: | ---: | ---: | ---: |
| First editor paragraph, ms | 918 | 889 | 1,109 | 1,075 |
| Decoded JavaScript, KiB | 2,223 | 2,116 | 2,223 | 2,116 |
| Main-thread work per key, ms | 267.5 | 34.1 | 193.7 | 26.1 |
| Input to next frame, median ms | 27.4 | 17.6 | 11.7 | 17.2 |
| Input to next frame, p95 ms | 399.7 | 26.1 | 172.2 | 23.7 |

The median touch sample increased by 5.5 ms even as the slowest inputs improved. Frame timing and load affect these measurements. Check a physical device before drawing conclusions about keyboard latency.

For 100 verified loopback writes, the median fell from 3.73 to 2.28 ms. With a separate 50-post blog in the notebook it fell from 6.69 to 2.57 ms. A second device fetched that change in 1.86 ms at the median, down from 2.76 ms.

In a separate browser test, ranking 30 queries across 12,000 synthetic entries took 49–72 ms after preparing headers, compared with 334 ms before the change. This measures ranking alone. A first search also pays for reading and indexing uncached notes.

## Findings and changes

| Priority | Finding | Change and regression coverage |
| --- | --- | --- |
| High | One character before many headings replaced most outline controls. A four-character browser trace showed 236 outline rows removed and recreated. Drag handlers also depended on shifting block positions. | Keep outline slots mounted, look up block targets on pointer interaction and register one editor drag source. Check `blockDrag`, `checklistGrip`, `dropNote` and `tabPositions`. |
| High | Saving could serialize and parse the whole note repeatedly. Restoring session undo could discard the file’s source mapping. | Cache by immutable document identity. Serialize changed independent paragraphs using their source ranges, check each replacement by parsing it, and keep the original text elsewhere. Fall back to the full serializer for structural edits, references and uncertain boundaries. Check `markdownWriting`, `editingDurability` and `workspace`. |
| High | Returning to the previous local text after a remote edit could suppress a save. Remote insertions around an unchanged paragraph could erase its local undo history. | Save from document changes, flush on navigation and backgrounding, and preserve unique unchanged blocks when mapping remote edits. Verify with two clients in `test:live`. |
| High | Undoing a paste could remove prior typing. Pasted Markdown could escape inline code. Enter could transfer a completed checkbox to an empty row. | Separate paste history, keep code literal, and sort newly inserted tasks with the existing list setting. Check `typing` and `blocks`. |
| Medium | Every query folded and sorted titles again. An interrupted read could permanently skip a batch. All tasks repeated database work as each search batch arrived. | Prepare titles once, limit result construction, retry a failed batch once, and update task groups independently. Check `searchScale`, `warmIndex`, `filteredTasks` and `lists`. |
| Medium | Waiting on a sync that started before the last edit could let a share proceed too early. Ordinary cursor moves echoed stale peer positions. | Queue one fresh sync after the active request. Send changed cursor positions to the other editors. Exercise overlapping requests, failures and ordered WebSocket messages in `npm test`. |
| Medium | Each sync reopened SQLite and inspected unrelated websites. | Keep up to eight notebook stores open in addition to the legacy store. Use committed changes and previous parents to select affected sites. Test eviction, ancestor moves, unpublishing and revocation. |
| Medium | Folder import pulled the YAML parser into ordinary startup. The browser test runner accepted misspelled test names. | Load the import and folder sync code on demand. Discover browser scenarios by filename and reject unknown filters before launching a browser. |

## Reproduce

Use Node.js 24 and [set up Chromium](development.md#choose-checks). Run these commands separately.

```sh
npm run build
npm run test:performance
npm run test:browser -- searchScale warmIndex
node scripts/serverPerformance.mjs
```

To compare an older build, pass its output directory to the same runner, for example `node scripts/performance.mjs ../previous/dist`. Set `NOTES_PROFILE=desktop` or `NOTES_PROFILE=touch` for one layout. `NOTES_RUNS` defaults to three.

The browser test opens a 1,000-note library. The first note has 60 sections, 360 paragraphs with inline formatting, 120 tasks and 60 code samples. It types 32 characters near the top with a requested 42 ms delay and leaves 450 ms for pending saves. Desktop also opens a second note and returns to verify the text. A mobile viewport requires an extra tap to open the note.

- Startup ends when the first editor paragraph is mounted. Script size uses decoded resource bytes at that point.
- Main-thread work per key divides Chromium task time over the full typing and save window by the input length. It includes background work in the tab.
- The input timing samples from `beforeinput` to a timer following the next animation frame. It estimates visible delay and excludes time queued before the event.
- The server benchmark writes an 8 KiB note among 1,000 siblings, then reads the revision from a second device. It checks acknowledgements and both bodies. Each condition has 20 warm-ups and 100 measured edits.

## Remaining limits

- Structural edits, multiline blocks and context-dependent Markdown still require whole-document serialization. The first open still builds the full editor document. Capture traces for large tables and attachment-heavy notes before optimizing those paths.
- Expanded task groups still mount their rows to keep keyboard access and drag targets. Very large groups may benefit from windowing after testing focus and drag behavior.
- Live editing can still create a recovery copy for incompatible changes. Ambiguous block moves use conservative replacement. Keep separate recovery and version-history tests.
- The touch profile is Chromium emulation. Native keyboard composition, Android SQLite, file providers, power usage and real network latency need device measurements.
