# Delegating work

Write the task spec to `$env:TEMP\paseo-spec-<title>.md`, then run:

```powershell
& "<cli>" spawn worker "Read the task spec: $env:TEMP\paseo-spec-<title>.md" -Agent "<agent>" -Model "<model>" -Effort "<effort>" -Title "<title>"
```

To give follow-up work to an existing worker, run `& "<cli>" tell <tab> "Read the task spec: $env:TEMP\paseo-spec-<title>.md"` instead.

For parallel delegation, ask the user whether to split worktrees; if approved, add `-Worktree "<worktree>"`. The worker then works in a separate worktree and branch forked from the current branch, and the orchestrator makes the merge decision.

## Models

| agent | model | effort |
|---|---|---|
| antigravity | gemini-4-neon | low, medium, high, xhigh |
| antigravity | gemini-4-hydrogen | low, medium, high, xhigh |
| antigravity | gemini-4-carbon | low, medium, high |
| claude | claude-opus-5-5 | low, medium, high, xhigh, max |
| codex | gpt-6.2-sol | low, medium, high, xhigh |

## Task spec format

```markdown
task: <purpose of the work and why>
scope: <scope of the work>
constraints: <constraints and requirements>
expected: <expected result and completion condition>
```

## Rules

- The spec describes only the work; it does not restate or override the rules in the skill documents.
- Use the model and reasoning effort the user approved.
- Keep each worker's worktree, tab, and task from the run output.
