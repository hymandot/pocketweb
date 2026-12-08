# PocketWeb

PocketWeb saves readable copies of web pages in a local library. Organize snapshots into collections, read them offline, and export collections as portable library files or standalone HTML.

![An empty PocketWeb library with a field for saving the first page](docs/library.png)

## Install PocketWeb

- **Windows 10 or 11 (x64).** Download the Windows `.exe` installer, run it, and choose **PocketWeb** from the Start menu. Installation is for your Windows user and requires no administrator rights. The installer is unsigned, so Windows may show a SmartScreen prompt.
- **Debian-compatible Linux (x86-64).** Open the `.deb` package in your graphical software installer, then launch **PocketWeb** from the applications menu. Requires glibc 2.39 or newer.

The library opens in your default browser. [Download PocketWeb from GitHub](https://github.com/hymandot/pocketweb/releases/latest)

The library starts empty and belongs to the browser profile used to open PocketWeb. After the first launch, the cached interface and saved pages work without Internet access. Export a library backup before clearing browser data, changing profiles, or moving to a new device. PocketWeb requires no account, subscription, API key, or hosted service.

[Mobile screenshot](docs/mobile.png)

## Everyday workflows

- **Save a page.** Paste a public URL into **Page address** and choose **Save page**. Use **Save options** to include photos in your first save. After your first save, use **Save a page** in the toolbar. You can search the library by ingredient even when you are offline.
- **Organize the library.** Create a collection and choose it when saving pages. Open a saved page’s menu to move it between collections, add tags, or archive it. Use the star to add a page to Favorites.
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

The Windows installer build uses PowerShell 7, the Node and Rust versions pinned in this repository, the MSVC C++ build tools, and Inno Setup 6.3 or newer. Run these commands from the repository root.

```powershell
npm ci
./tools/windows/package.ps1 -TestEngine
```

The script builds for x64 with the crates.io lockfile in `tools/windows` and writes the installer to `release/`. Pass `-InnoCompiler` if `ISCC.exe` is installed outside the default Inno Setup 6 directory. Windows CI tests the installed copy with Edge and uploads the installer artifact.

## Architecture

[`engine/`](engine) contains the Rust capture server and embeds the production interface. [`frontend/`](frontend) contains the TypeScript/Vite application, service worker, and browser-managed library storage. The engine retrieves public pages and extracts readable content, while the browser profile retains the library and available page assets for offline use. [`tools/windows/`](tools/windows) contains the Windows packaging scripts.

## Design and scope

[Architecture and capture limits](docs/architecture.md) · [Product comparison and validation](docs/validation.md)

The MIT license covers the PocketWeb implementation. The bundled font and dependency notices are included in the installer. Saved and imported content retains its original rights and attribution.
