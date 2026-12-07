import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

NOTICE_NAME = re.compile(
    r"^(LICEN[CS]E|COPYING|COPYRIGHT|NOTICE|UNLICENSE|AUTHORS)([._-]|$)", re.IGNORECASE
)
TOOLS = Path(__file__).parent


def main(destination: Path) -> None:
    host = next(
        line.removeprefix("host: ")
        for line in subprocess.check_output(["rustc", "-vV"], text=True).splitlines()
        if line.startswith("host: ")
    )
    cargo = os.environ.get("CARGO", "cargo")
    metadata = json.loads(
        subprocess.check_output(
            [
                cargo,
                "metadata",
                "--offline",
                "--locked",
                "--format-version",
                "1",
                "--filter-platform",
                host,
            ],
            text=True,
        )
    )
    destination.mkdir(parents=True, exist_ok=True)
    supplemental = set(
        (TOOLS / "supplemental-crate-notices.txt")
        .read_text(encoding="utf-8")
        .splitlines()
    )
    for notice in (TOOLS / "windows" / "notices").iterdir():
        if notice.is_file():
            shutil.copyfile(notice, destination / notice.name)
    for package in metadata["packages"]:
        if package["source"] is None:
            continue
        name = f"{package['name']}-{package['version']}"
        source = Path(package["manifest_path"]).parent
        notices = {
            path
            for path in source.iterdir()
            if path.is_file() and NOTICE_NAME.match(path.name)
        }
        if package["license_file"]:
            notices.add(source / package["license_file"])
        if not notices:
            if name not in supplemental:
                raise RuntimeError(f"Missing license notice for {name}.")
            continue
        crate = destination / "rust" / name
        crate.mkdir(parents=True, exist_ok=True)
        for notice in sorted(notices):
            shutil.copyfile(notice, crate / notice.name)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
