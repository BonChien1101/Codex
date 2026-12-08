# GitHub issue tracker

Issues and specs for this repo live in `BonChien1101/Codex`. Use `gh` from the repo root. Verify the target with `gh repo view --json nameWithOwner` before the first issue write in a session.

## Common operations

- Publish a ticket or spec with `gh issue create --title "..." --body-file <file>`.
- Fetch a ticket with `gh issue view <number> --json number,title,body,labels,comments`.
- List open issues with `gh issue list --state open --json number,title,body,labels,comments`. Use `--label` and `--state` as needed.
- Post comments with `gh issue comment <number> --body-file <file>`. To close an issue, post the reason, then run `gh issue close <number>`.
- Change triage labels with `gh issue edit <number> --add-label <label>` or `--remove-label <label>`. Use the mapping in `triage-labels.md`.

## Sub-issues and dependencies

- Link a new child with `gh issue create --parent <parent> ...` or an existing child with `gh issue edit <parent> --add-sub-issue <child>`. If sub-issues are unavailable, add `Part of #<parent>` to the child body.
- Record blockers with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>`. If native dependencies are unavailable, add `Blocked by: #<n>, #<n>` to the child body.
- For a native dependency, inspect `gh issue view <child> --json blockedBy` and count blockers whose state is `OPEN`. A child is unblocked when all its blockers are closed.

## Pull requests as a triage surface

**PRs as a request surface: no.**

If enabled, use `gh pr view <number>` and `gh pr diff <number>` to inspect PRs. Use `gh pr view <number> --comments` for comments, `gh pr comment` to reply, `gh pr edit` to change labels, and `gh pr close` to close. During discovery, use `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open'` and filter out authors whose `author_association` is `OWNER`, `MEMBER`, or `COLLABORATOR`. Resolve a bare number with `gh pr view` first, then `gh issue view`.

## Wayfinding operations

- Use one issue labeled `wayfinder:map` for the Notes, Decisions-so-far, and Fog sections. Use one linked sub-issue per ticket with the corresponding `wayfinder:<type>` label (`research`, `prototype`, `grilling`, or `task`). If sub-issues are unavailable, use a task list in the map and a parent reference in each child.
- Pick the first open, unblocked, unassigned child in map order. Claim it with `gh issue edit <number> --add-assignee @me` before starting.
- Resolve a ticket by commenting with the answer and closing it. Add a short summary and a link to the answer in the map’s Decisions-so-far section.
