from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from subprocess import run
from urllib.request import urlopen
import json
import sys
import time


root = Path(__file__).resolve().parent.parent
destination = Path(sys.argv[1] if len(sys.argv) > 1 else root / '.deps').resolve()
cache = destination / 'archives'
cache.mkdir(parents=True, exist_ok=True)
registry = destination / 'vendor' / 'usr' / 'share' / 'cargo' / 'registry'
manifest = json.loads((root / 'tools' / 'debian-crates.json').read_text())


def get_archive(entry):
    address = entry['url']
    archive = cache / address.rsplit('/', 1)[1]
    if archive.is_file() and sha256(archive.read_bytes()).hexdigest() == entry['sha256']:
        return archive
    snapshot_address = 'https://snapshot.debian.org/file/' + entry['snapshotId']
    for url in (address, address, snapshot_address):
        try:
            with urlopen(url, timeout=20) as response:
                payload = response.read(16 * 1024 * 1024)
            if sha256(payload).hexdigest() != entry['sha256']:
                raise ValueError('SHA-256 mismatch')
            archive.write_bytes(payload)
            return archive
        except (OSError, ValueError) as error:
            failure = error
            time.sleep(0.25)
    raise RuntimeError(f'Could not retrieve {address}: {failure}')


with ThreadPoolExecutor(max_workers=8) as executor:
    archives = list(executor.map(get_archive, manifest))

for entry, archive in zip(manifest, archives, strict=True):
    checksum = json.dumps({'package': entry['sha256'], 'files': {}}) + '\n'
    if all((registry / crate / '.cargo-checksum.json').is_file() and
           (registry / crate / '.cargo-checksum.json').read_text() == checksum for crate in entry['crates']):
        continue
    run(['dpkg-deb', '-x', str(archive), str(destination / 'vendor')], check=True)
    for crate in entry['crates']:
        (registry / crate / '.cargo-checksum.json').write_text(checksum)

config = '[source.crates-io]\nreplace-with = "debian"\n[source.debian]\ndirectory = ' + json.dumps(str(registry)) + '\n'
(destination / 'cargo.toml').write_text(config)
print(f'Verified {len(archives)} archives. Cargo config is at {destination / "cargo.toml"}.')
