## Tests and commits

- Test observable behavior and critical invariants, not implementation details or cosmetic output.
- Keep functional tests independent of mutable copy. For Telegram, assert command syntax, confirmation tokens, and the meaning of safety-critical instructions rather than exact prose.
- Prefer a small, meaningful suite. Add tests when they protect against a meaningful regression; remove redundant coverage instead of adding test-only selectors.
- Use sequential, atomic commits with Conventional Commit messages.

## Agent skills

### Indonesian user-facing copy

These rules apply to all new and existing user-facing copy in the Web Dashboard and Telegram Bot:

- Always consult and apply the [Bahasa Indonesia Plain skill](.skills/bahasa-indonesia-plain/SKILL.md) ([upstream gist](https://gist.github.com/orepras/3e1ca8974fc51d11825f142fa6a66635)) when creating or editing Indonesian copy.
- Write natural, concise, straightforward Indonesian. Preserve the original meaning and business context.
- Use the domain terminology in [CONTEXT.md](CONTEXT.md). Keep familiar English terms when they sound more natural to users.
- Avoid generic AI filler, redundant explanations, and excessive em dashes. Prefer a short sentence, colon, or line break when it reads better. Keep em dashes where they make compact text easier to scan or serve a clear purpose, such as separating Telegram help commands from their descriptions or marking unavailable values.

### Issue tracker

Issues and PRDs live in GitHub Issues for `a8k-lab/sales-visit`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: root `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.
