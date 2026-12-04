# Architecture

PocketWeb runs a loopback Rust server and a locally bundled TypeScript interface. The server starts with no session, remote connection, or capture queue. Browser storage is scoped to the browser profile and app address. Keeping the default port preserves that address across launches.

## Capture pipeline

1. The save form passes the selected address, image choice, and download limit to the loopback capture endpoint.
2. The engine validates the scheme, authority, port, and resolved addresses. It pins DNS results to the connection and revalidates each requested address. Outbound credentials, cookies, system proxies, and proxy discovery are disabled.
3. The engine checks the origin’s `robots.txt` and waits between requests. Redirects stay in the selected origin. The application asks the user to submit a different address when a redirect would leave that scope.
4. The extractor converts readable HTML or plain text into typed blocks and source links. It discards interactive elements, executable content, and presentation markup. Declared restrictions such as access denial, `noarchive`, and recognized structured paywall markers stop capture.
5. With images enabled, the page can have up to four fetched same-origin image dependencies. The engine validates the raster format and checks header dimensions before returning the bytes. The frontend stores each SHA-256 asset once and refers to it by digest from the reading blocks.
6. The browser writes a revision-checked IndexedDB snapshot and updates its incremental in-memory full-text index. Link and matching-body duplicates are detected before insertion. Search covers the full saved text, title, summary, original address, source, and tags. Common recipe, travel, outdoors, and tutorial terms suggest a tag from the title and summary.

## Network and storage limits

| Limit | Current behavior |
| --- | --- |
| Capture concurrency | One active capture across the local engine. |
| Scope | A single public HTTP or HTTPS origin on its standard port. Images are opt-in. Links are saved as references. |
| Requests | One second minimum interval, higher where a supported crawl delay is present. A crawl delay above 12 seconds yields a retry message. |
| Time | Four seconds to resolve a hostname, five seconds to connect, ten seconds per request, and 46 seconds overall. |
| Limits per page | Adjustable 1–10 MiB download budget, 2 MiB document cap, 512 KiB robots cap, four redirects, four raster resources of up to 900 KiB each. |
| Library | 5–100 MiB configurable, 50 MiB by default, subject to browser quota. Import bounds are 105 MiB per package and 2 MiB per HTML or text file. |
| Images | JPEG, PNG, and non-animated WebP candidates, up to 4,096 pixels per side and 8 million pixels total. Repeated assets are deduplicated. |

Robots handling follows the RFC’s user-agent grouping and path-matching rules, with stricter behavior for inaccessible robots files and cross-origin redirects. PocketWeb uses the published site policy as one signal alongside response status and page metadata. The engine uses anonymous HTTP requests and enforces access controls. [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html)

## Portable formats

- A `.pocketweb` file is UTF-8 JSON with `format`, `version`, `sha256`, and `payload`. Version 1 uses `pocketweb-collection` as the format name. The payload has a title, articles, collection membership, and content-addressed raster assets. Its checksum is SHA-256 over the UTF-8 bytes of the compact JSON serialization of `payload`, in field order as stored in the file. Each decoded raster has an independent digest. The importer bounds the input, checks digests, validates record types, rejects missing referenced assets, and assigns new library IDs where needed. Checksums detect data changes. Signer authentication is outside the format.
- A share file is one HTML document with escaped article text, source attribution, eligible inline raster assets, and a prebuilt token index for local search. Links between included source pages resolve within the file. It declares a content security policy that only permits the generated search and navigation script by hash. The manifest meta element records the exported payload revision and digest. The JSON package is the format for import and full integrity checking.

The shell caches its built resources through a versioned service worker. Capture requests always go through the running local engine. The standalone HTML works independently of both the service worker and PocketWeb.

## Security and limitations

The engine checks loopback authority, request origin, and the application request header. It serves only embedded files. Page markup, script, remote styles, and iframes do not enter the reader. Imports use inert HTML parsing and structured, escaped output. The package format uses no archive expansion or filesystem writes.

The MVP is intended for static public articles, guides, recipes, and documentation. Script-rendered pages, audio, video, live feeds, PDFs, cross-origin media, nonstandard ports, and authenticated resources are outside capture scope. Extraction is heuristic and does not guarantee page fidelity or infer redistribution rights. “Offline ready” describes the saved reading copy. Configured budgets and media omissions can change completeness. Local data is protected by the user’s browser profile and OS permissions. A browser data reset deletes local storage unless the user exported a backup.

Future work includes browser toolbar capture, additional language coverage, richer document support, larger collections, image transcoding, and installers for more platforms. PocketWeb distributes a Debian package for x86-64 Linux and a per-user Windows installer for x64. Both use the system's default browser for the reading library.
