CARGO ?= cargo
CARGO_OFFLINE = $(CARGO) --config .deps/cargo.toml

.PHONY: dependencies build test lint package
dependencies:
	npm ci
	python3 tools/debian-deps.py

build:
	npm run build
	$(CARGO_OFFLINE) build --offline --locked --release -j 2

test:
	npm test
	$(CARGO_OFFLINE) test --offline --locked -j 2

lint:
	npm run lint
	$(CARGO) fmt --all --check
	$(CARGO) clippy --config .deps/cargo.toml --offline --locked --all-targets -j 2 -- -D warnings

package:
	bash tools/package-linux.sh
