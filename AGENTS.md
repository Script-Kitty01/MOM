## Agent skills

### Issue tracker

Issues and specs live as GitHub Issues in `Script-Kitty01/MOM` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Commit standards

Use Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`) with optional `(#<issue>)`.

### Branching

Never commit feature work directly to `main`. Create a branch per issue (e.g. `feat/<issue>-<short-slug>`) and open a PR targeting `main` with `Closes #<issue>`.

### Writing style

Use simple, direct technical English in chat, issues, PRs, and docs. Keep exact domain terms from `GLOSSARY.md` and code identifiers (e.g. `Waiting Window`), and pair them with short, everyday sentences.
