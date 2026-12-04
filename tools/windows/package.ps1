param(
    [string] $InnoCompiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    [switch] $TestEngine
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$release = New-Item -ItemType Directory -Force (Join-Path $root 'release')
$workspace = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) "pocketweb-$([guid]::NewGuid())")
$previousRustFlags = $env:RUSTFLAGS

try {
    Push-Location $root
    npm run build
    Copy-Item Cargo.toml, rust-toolchain.toml $workspace
    Copy-Item -Recurse engine, dist $workspace
    Copy-Item (Join-Path $PSScriptRoot 'Cargo.lock') $workspace
    Set-Location $workspace

    $target = 'x86_64-pc-windows-msvc'
    $env:RUSTFLAGS = '-C target-feature=+crt-static'
    if ($TestEngine) {
        cargo test --locked --target $target -j 2
    }
    cargo build --locked --release --target $target -j 2
    $binary = Join-Path $workspace "target\$target\release\pocketweb.exe"
    $version = (& $binary --version).Split(' ')[1]

    $payload = New-Item -ItemType Directory (Join-Path $workspace 'installer')
    Copy-Item $binary $payload
    $licenses = New-Item -ItemType Directory (Join-Path $payload 'licenses')
    Copy-Item (Join-Path $root 'LICENSE') (Join-Path $licenses 'PocketWeb-MIT.txt')
    foreach ($font in @('manrope', 'newsreader')) {
        Copy-Item (Join-Path $root "node_modules\@fontsource-variable\$font\LICENSE") (Join-Path $licenses "$font-OFL.txt")
    }
    $metadata = cargo metadata --locked --format-version 1 --filter-platform $target | ConvertFrom-Json
    $crateLicenses = New-Item -ItemType Directory (Join-Path $licenses 'rust')
    $supplementalNotices = @('fxhash-0.2.1', 'include_dir-0.7.3', 'include_dir_macros-0.7.4', 'mac-0.1.1', 'phf-0.10.1', 'phf_codegen-0.10.0', 'phf_generator-0.10.0', 'phf_shared-0.10.0', 'selectors-0.25.0', 'servo_arc-0.3.0')
    Copy-Item (Join-Path $PSScriptRoot 'notices\*') $licenses
    foreach ($crate in $metadata.packages) {
        if (-not $crate.source) { continue }
        $crateVersion = "$($crate.name)-$($crate.version)"
        $crateRoot = Split-Path $crate.manifest_path
        $notices = @(Get-ChildItem -LiteralPath $crateRoot -File | Where-Object { $_.Name -match '^(LICENSE|LICENCE|COPYING|COPYRIGHT|NOTICE|UNLICENSE|AUTHORS)([._-]|$)' })
        if ($crate.license_file) { $notices += Get-Item -LiteralPath (Join-Path $crateRoot $crate.license_file) }
        $notices = @($notices | Sort-Object FullName -Unique)
        if ($notices.Count -eq 0) {
            if ($crateVersion -in $supplementalNotices) { continue }
            throw "Missing license notice for $crateVersion."
        }
        $crateFolder = New-Item -ItemType Directory (Join-Path $crateLicenses $crateVersion)
        $notices | Copy-Item -Destination $crateFolder
    }

    & $InnoCompiler "/DAppVersion=$version" "/DPayloadDir=$($payload.FullName)" "/O$($release.FullName)" (Join-Path $PSScriptRoot 'pocketweb.iss')
} finally {
    $env:RUSTFLAGS = $previousRustFlags
    Pop-Location
    Remove-Item -LiteralPath $workspace -Recurse -Force
}
