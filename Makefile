CARGO ?= cargo

.PHONY: dependencies build test lint package
dependencies:
	npm ci
	$(CARGO) fetch --locked

build:
	npm run build
	$(CARGO) build --offline --locked --release -j 2

test:
	npm test
	$(CARGO) test --offline --locked -j 2

lint:
	npm run lint
	$(CARGO) fmt --all --check
	$(CARGO) clippy --offline --locked --all-targets -j 2 -- -D warnings

package:
	CARGO="$(CARGO)" bash tools/package-linux.sh
