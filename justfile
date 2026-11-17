set dotenv-load := false

mod connector 'packages/harness-connector/justfile'
mod playground 'apps/playground/justfile'

default:
    @just --list --list-submodules

# Run the playground behind devhost (https://t3chat${DEVHOST_DEV_EXT})
dev:
    devhost start --detach

fmt:
    bun run --bun oxfmt --config oxfmt.config.ts .

fmt-check:
    bun run --bun oxfmt --config oxfmt.config.ts --check .

lint:
    bun run --bun oxlint --config oxlint.config.ts --deny-warnings .

fix:
    bun run --bun oxlint --config oxlint.config.ts --fix .
    bun run --bun oxfmt --config oxfmt.config.ts .

typecheck:
    just connector typecheck
    just playground typecheck

unused:
    just connector unused
    just playground unused

test:
    just connector test
    just playground test

# Validate without modifying files
check: fmt-check lint typecheck unused test
