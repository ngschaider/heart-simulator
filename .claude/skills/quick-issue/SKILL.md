---
name: quick-issue
description: Create a GitHub issue from a short description. Generates a concise title (<80 chars) and uses the provided description as the body, then files it via the gh CLI. Use when user provides a bug/feature description and wants an issue created, or says "create an issue", "file this", "open an issue for".
---

# Quick Issue

## Workflow

1. Read the user's description (provided in the invocation args or the message).
2. Generate a title: ≤80 characters, imperative phrasing, no trailing punctuation.
3. Create the issue:

```bash
gh issue create \
  --repo ngschaider/labcontrol \
  --title "<generated title>" \
  --body "<user description>" \
  --label needs-triage
```

4. Report the generated title and body.

## Rules

- **No code edits** — this skill only files issues, never touches files.
- Title must be ≤80 chars, specific, and start with a verb ("Add", "Fix", "Support", "Expose", "Remove").
- Body is the user's description verbatim — do not paraphrase.
- Always add the `needs-triage` label.
