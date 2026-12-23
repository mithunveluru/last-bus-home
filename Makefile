PY := .venv/bin/python

.PHONY: setup data toy-data build audit test test-py test-diff test-web e2e lint deps-check verify dev bench lighthouse clean

setup: .venv/.installed web/node_modules/.installed

.venv/.installed: pipeline/requirements.txt
	python3 -m venv .venv
	$(PY) -m pip install --quiet --require-hashes -r pipeline/requirements.txt
	touch $@

web/node_modules/.installed: web/package-lock.json
	cd web && npm ci --no-fund && npx playwright install chromium
	touch $@

data: setup
	$(PY) -m pipeline.build

toy-data: setup
	$(PY) -m pipeline.build --feed tests/fixtures/toy --out build/toy-data --report build/toy-quality.json > build/toy-data.log

audit: setup
	$(PY) -m pipeline.audit

build: data
	cd web && npm run build

test: test-py test-diff test-web

test-py: data
	$(PY) -m pytest tests/py -q --ignore tests/py/test_differential.py

test-diff: data
	$(PY) -m pytest tests/py/test_differential.py -q -s

test-web: data
	cd web && npm test

e2e: build toy-data
	cd web && npm run e2e

lint: setup
	.venv/bin/ruff check pipeline tests/py
	cd web && npm run lint && npm run typecheck

deps-check: setup
	cd web && npm audit --audit-level=moderate

# The unit suites share nothing, so they run side by side. The browser tests need the CPU alone.
verify: data
	$(MAKE) -j4 test lint deps-check
	$(MAKE) e2e
	@echo "verify passed"

dev: data
	cd web && npm run dev

bench: data
	cd web && npm run bench

lighthouse: build
	sh web/tools/lighthouse.sh

clean:
	rm -rf build web/dist
