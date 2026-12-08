# PocketWeb

PocketWeb saves readable copies of public web pages in a library on your device. Search saved text offline, group pages into collections, and share a collection as a self-contained HTML file that opens in a browser.

[Download PocketWeb](https://github.com/hymandot/pocketweb/releases/latest) · [Mobile view](docs/mobile.png)

![An empty PocketWeb library with a field for saving the first page](docs/library.png)

## Install

- **Windows 10 or 11 (x64).** Download the Windows `.exe` installer, run it, and choose **PocketWeb** from the Start menu. Installation is for your Windows user and requires no administrator rights. The installer is unsigned, so Windows may show a SmartScreen prompt.
- **Debian-compatible Linux (x86-64).** Open the `.deb` package in your graphical software installer, then launch **PocketWeb** from the applications menu. Requires glibc 2.39 or newer.

PocketWeb opens in your default browser. After the first launch, the app and saved pages work offline in that browser profile. Export a backup before clearing browser data, changing profiles, or moving to a new device.

## Save, read, and share

1. **Save a page.** Paste a public URL and select **Save page**. Use **Save options** to include supported photos. The engine saves readable text from static pages and can include eligible images from the same site.
2. **Find it later.** Add tags or move the page into a collection. Use Ctrl+K or Command+K to search titles and saved text. **Verify saved copy** checks whether the extracted text and expected assets are available offline.
3. **Share or back up.** Use **Share collection → Download HTML** to make a standalone reading file. Export a `.pocketweb` package to move collections between libraries, or back up the whole library in Settings. **Import** also accepts local HTML and text files.

The interface is available in English, Spanish, and Arabic. Arabic uses a right-to-left layout.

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

[MIT license](LICENSE) covers the PocketWeb implementation. The installer includes notices for the bundled font and dependencies. Saved and imported content retains its original rights and attribution.
