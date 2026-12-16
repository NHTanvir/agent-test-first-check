# agent-test-first-check: a deterministic test-first hook for AI coding agents (no model calls)

```
agent-test-first-check init --agent claude   # hooks + .agent-test-first.json (diff first)
agent-test-first-check status                # phase, last run, line budget left
# in your chat, to pause or resume: test-first off / test-first on
```

A red → green → refactor state machine driven by the **exit code of real test runs**, not by an LLM.

- Editing a test file is always allowed and arms the next failing run.
- A test run that exits non-zero after a test changed gives **red** (pytest exit 5 or "no tests found" does not count). In red, source edits may add up to `maxLinesPerCycle` net lines (default 80).
- A zero-exit run gives **green** and resets the cycle. In green, source may grow by at most `refactorSlack` net lines (default 5); more needs a new red.
- Every denial names the next legal step.
- Test commands (`pytest`, `manage.py test`, `vitest`, `jest`, `go test`, `cargo test`, `dotnet test`, `rspec`, `phpunit`, `npm test`, ... plus your `testCommands`) are rewritten to `agent-test-first-check run --b64 ...`, which runs the original command, passes output and the exit code through, and records the result. No reporters needed.
- Bypasses are covered: shell writes (`>`, `tee`, `sed -i`, `cp`, `mv`) and MCP tools with a path argument go through the same rule; `.agent-test-first/` and the config file cannot be edited by the agent.
- Only you can switch it off: `test-first off` / `test-first on` is caught by the prompt hook and never reaches the model.
- Root is the git toplevel, or `AGENT_TFC_ROOT`, or `root` in `.agent-test-first.json`.

Claude Code and Codex use `PreToolUse`/`PostToolUse`/`UserPromptSubmit`; Gemini CLI uses `BeforeTool`/`AfterTool`/`BeforeAgent`. Denials are JSON on stdout with exit code 0.

## Limits

- Line budgets are a proxy for "minimal implementation"; the tool does not judge test quality.
- The command rewrite relies on the agent honouring `updatedInput` (Claude, Codex) or `hookSpecificOutput.tool_input` (Gemini); the `post` hook is a fallback that reads the exit code from the tool response.
- Windows runs wrapped commands through `cmd /c`; untested.

MIT licensed.
