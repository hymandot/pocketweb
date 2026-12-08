# Product validation

## Comparable products

| Product | Documented strength | PocketWeb’s product choice |
| --- | --- | --- |
| wallabag | Open-source article extraction, a clean reader, imports, and browser and mobile integrations. It offers self-hosting and a managed service. [wallabag](https://wallabag.org/) | A local desktop launch pairs the reader with collection files that recipients can open offline. |
| Raindrop.io | Bookmark organization, sharing, and rich search. Its Pro plan includes full-text search, permanent copies, and cloud backups. [Raindrop.io Pro](https://raindrop.io/pro) | Search and archiving live on the device. Share files travel through the sender’s existing channels. |
| SingleFile | Browser extension and CLI that can save a faithful page copy as one HTML file. [SingleFile source and documentation](https://github.com/gildas-lormeau/SingleFile) | PocketWeb extracts a reading copy, indexes a personal library, and packages multiple related pages into a searchable file. |

The browser tests cover finding saved content, reopening the library offline, and sharing a collection as a standalone reading file. See the [end-to-end tests](../tests/library.e2e.mjs) for the fixtures and assertions.

## Workflow checks

- Start with an empty library, import a recipe, then search by an ingredient in its text. Open the recipe, mark it finished, and favorite it. Reload to check that the changes persist. A separate upgrade test checks that the old starter samples are removed and personal saves are kept.
- Import a locally saved recipe into a new collection. Export HTML and open it in a fresh browser context with networking disabled. Search it and open its full text. Import the versioned package into a separate profile and check the restored collection.
- Open the application at a mobile viewport, switch to Arabic, and check right-to-left layout without horizontal overflow. Reload offline and open a saved article.
- Exercise the Rust server’s loopback restrictions, URL validation, private network rejection, policy checks, extraction, body limits, MIME checks, and static file boundaries.

## Benchmarks

Run the same measurements with the release build and the Chrome binary of your choice.

```sh
npm run bench -- https://example.com/ https://deb.debian.org/debian/README https://www.debian.org/releases/stable/amd64/
```

The 0.1.0 run used the executable extracted from the installer on Debian Linux x86-64, an Intel Core i5-2410M, and Chrome 156 with GPU acceleration disabled. The browser render and heap figures are medians of five fresh browser contexts. Engine startup is process launch through a successful loopback health request. Chrome RSS sums the resident memory of Chrome processes and can count a shared page more than once.

| Measurement | Observed |
| --- | ---: |
| Engine launch to ready | 34 ms |
| First library render | 741 ms |
| Renderer JavaScript heap | 2.49 MiB |
| Engine RSS | 9.2 MiB |
| Summed Chrome process RSS | 857.7 MiB |
| Benchmark documents offline ready | 5 of 5 |
| Benchmark library serialized size | 7,031 bytes excluding cover images |
| Extra serialized bytes avoided by rejecting one matching-body duplicate | 1,722 bytes |
| Successful live URL captures | 2 of 3 |

The public example page and Debian installation guide produced offline-ready copies in the final run. The Debian archive README hit a connection timeout. An earlier run captured one of the same three URLs. These spot checks cover specific URLs under the network conditions at the time. The host had about 8 GiB of RAM.

The 0.1.0 verification passed 11 Rust unit and HTTP integration checks, seven TypeScript checks, and five Chrome workflows, including a live public-page capture and offline reload. Type checking, Rust formatting, Clippy, the production build, and Debian package inspection also passed.

Version 0.1.1 passed 11 Rust checks, seven TypeScript checks, and seven Chrome workflows. The browser checks covered the empty library, the upgrade from bundled samples, user-created collections, import and sharing, Arabic right-to-left layout, and saving and reading the public Example Domain offline. Type checking, Rust formatting, Clippy, the production build, and Debian package inspection also passed.
