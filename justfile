set dotenv-load := false

mod connector 'packages/harness-connector/justfile'
mod playground 'apps/playground/justfile'

default:
    @just --list --list-submodules

# Run the playground behind devhost (https://t3chat${DEVHOST_DEV_EXT})
dev:
    devhost start --detach

fmt:
    bun fmt --no-script --config oxfmt.config.ts .

fmt-check:
    bun fmt --no-script --config oxfmt.config.ts --check .

lint:
    bun lint --no-script --config oxlint.config.ts --deny-warnings .

fix:
    bun lint --no-script --config oxlint.config.ts --fix .
    bun fmt --no-script --config oxfmt.config.ts .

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

# Remove ignored, reinstallable outputs and expired scratch files
clean:
    #!/bin/sh
    set -eu
    git config --no-includes --file .cleanup --list >/dev/null
    targets=$(git config --no-includes --file .cleanup --get-all clean.path) || test "$?" -eq 1
    printf '%s\n' "$targets" | while IFS= read -r target; do
        case "$target" in
            '') continue ;;
            /*|../*|*/../*|*/..|..|.|./*|*/./*) exit 1 ;;
            */) [ -d "$target" ] && [ ! -L "${target%/}" ] || continue ;;
            *) [ -f "$target" ] && [ ! -L "$target" ] || continue ;;
        esac
        git --literal-pathspecs clean -fdX -- "$target"
    done
    if [ -d .tmp ] && [ ! -L .tmp ] && git check-ignore -q -- .tmp/; then
        find .tmp -xdev -mindepth 1 -maxdepth 1 -type f -mtime +0 -ctime +0 \
            -exec git --literal-pathspecs clean -fX -- {} +
    fi
