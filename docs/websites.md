# Connect a website

A website supplies its current text and a list of editable fields. Notes imports one database row per page or language and provides a public JSON feed. The site needs a one-time integration to read this feed.

## Set up the site

Serve a UTF-8 JSON file at `https://your-site.example/notes-site.json`. Allow anonymous cross-origin GET requests for this public file or give the editor a copy to upload. Keep the decoded file under 512 KiB. Only include text that may become public.

```json
{
  "version": 1,
  "name": "Example",
  "origin": "https://your-site.example",
  "pages": [{
    "id": "home",
    "path": "/",
    "title": "Home",
    "language": "en",
    "fields": [
      { "key": "seoTitle", "label": "SEO title", "value": "Example studio", "max": 80 }
    ],
    "blocks": [
      { "key": "hero", "type": "h1", "text": "Welcome", "max": 60 },
      { "key": "intro", "type": "p", "text": "Meet the team.", "max": 320 }
    ]
  }]
}
```

- Give each page a unique ID and path. Use a separate path for each language.
- Use up to 50 pages, 20 distinct properties across the site and 100 blocks per page. For each page include a `fields` array, which may be empty, and at least one block.
- Use stable keys starting with a letter, followed by letters, digits, underscores or hyphens, up to 48 characters total. Reuse the same label for the same property. Supply a length limit of 1–4000 characters for each value.
- Use plain text in the order it appears on the page. Supported blocks are `h1`, `h2`, `h3` and `p`. Give buttons, menu labels and metadata their own properties. Keep link destinations, templates and styles in the site code.

## Import and publish

In a synced notebook, open a note without children or a database. Choose **⋯ → Publish to website…** and enter the site address or select a file. Review the pages and properties. Turn automatic publishing off to start with a private draft.

Once connected, copy the public feed URL from this dialog into the website integration. A successful GET returns a snapshot like this one.

```json
{
  "version": 1,
  "updatedAt": 1800000000000,
  "pages": [{
    "id": "home",
    "path": "/",
    "language": "en",
    "fields": { "seoTitle": "Example studio" },
    "blocks": { "hero": "Welcome", "intro": "Meet the team." }
  }]
}
```

Read this URL from the website server, edge function or build. Check the version, expected keys and lengths before inserting escaped text into fixed positions. Never interpret copy as HTML, scripts or template code. Keep a static fallback and use a short timeout. A purely static build needs a rebuild trigger to pick up changes. An edge function can refresh its cache on each visit.

Anyone with the URL can read the published snapshot. No notebook credentials belong in the site. Extra rows, private columns, the parent note, nested notes and attachments are excluded. The initial mapping stays fixed. Adding a page in the database alone will not publish it.

Automatic updates wait for 30 seconds of stable, synced copy. **Publish now** skips this delay. If a length check or the block structure fails, the previous version remains available. Moving an imported page out of its database, archiving it or removing it hides the feed. A paused connection keeps the published version. Disconnecting revokes the URL and leaves the database in Notes. To import again after disconnecting, start with a new note. Copies already cached by the website can persist until its cache expires.
