# PocketWeb

PocketWeb is a local reading library for web pages you want to keep. Save a recipe before a trip, file a how-to guide for later, or send a collection that opens in an ordinary browser without an account. PocketWeb uses a Rust capture engine and a TypeScript interface.

![An empty PocketWeb library with a field for saving the first page](docs/library.png)

## Install on Linux

Download the `.deb` package from the latest release, open it in your graphical software installer, and launch **PocketWeb** from the applications menu. An existing default browser opens the library. The current package targets Debian-compatible x86-64 Linux with glibc 2.39 or newer. [GitHub releases](https://github.com/hymandot/pocketweb/releases/latest)

The library starts empty and belongs to the browser profile used to open PocketWeb. After the first launch, the cached interface and saved pages work without Internet access. Export a library backup before clearing browser data, changing profiles, or moving to a new device. PocketWeb requires no account, subscription, API key, or hosted service.

[Mobile screenshot](docs/mobile.png)

## Everyday workflows

- **Save a recipe.** Paste a public URL into **Page address** and choose **Save page**. Use **Save options** to include photos in your first save. After your first save, use **Save a page** in the toolbar. You can search the library by ingredient even when you are offline.
- **Plan a trip.** Create a collection and choose it when saving pages. Open a saved page’s menu to move it between collections, add tags, or archive it. Use the star to add a page to Favorites.
- **Share a set of reading material.** Open a collection and choose **Share collection**, then **Download HTML**. Send the file through any channel you choose. Recipients can open, read, and search it directly in a browser. Share content you have permission to redistribute.
- **Move or back up your reading.** Download a `.pocketweb` package from a collection or export the entire library in Settings. **Import** accepts those packages and local HTML and text files. The versioned package is documented in [architecture](docs/architecture.md).
- **Check an offline copy.** Choose **Verify saved copy** from the page menu. **Offline ready** means the extracted text and expected saved assets are available. **Partial copy** indicates omissions in the capture.

The interface supports English, Spanish, and Arabic with right-to-left layout. Press Ctrl+K or Command+K to search once you have saved a page.

Version 0.1.1 removes built-in samples from existing libraries. Collections containing your own saved pages remain available, including collections with the original starter names.

## Build from source

The verified path uses Linux, Node from [`.nvmrc`](.nvmrc), Rust from [`rust-toolchain.toml`](rust-toolchain.toml), and Python 3.11+, Make, a C compiler, `dpkg-deb`, and `objdump`. The pinned Rust dependencies come from a hash-verified Debian source set. The release build embeds the compiled interface into the engine.

```sh
make dependencies
make build
target/release/pocketweb --open
```

Use [http://127.0.0.1:4317](http://127.0.0.1:4317) when opening the running application manually. `npm run dev` serves the interface for development. Run the installed engine or release binary for URL capture.

```sh
make lint
make test
npm run test:e2e
make package
```

Browser tests expect a running production build and Chromium or Chrome. Set `POCKETWEB_URL` to change the app address and `CHROME_PATH` to choose the executable. `make package` creates a Debian installer in `release/`. The GitHub Actions workflow builds, checks, tests, and uploads the installer.

## Design and scope

[Architecture and capture limits](docs/architecture.md) · [Product comparison and validation](docs/validation.md)

The MIT license covers the PocketWeb implementation. The bundled font and dependency notices are included in the installer. Saved and imported content retains its original rights and attribution.
