# Pristine — The First-Time Principle

Engineering Entropy Auditor for AI-assisted development

[简体中文](README.md) | **English**

![Pristine](cover.png)

![LICENSE](https://img.shields.io/badge/LICENSE-MIT-333?style=flat-square)
![Version](https://img.shields.io/badge/Version-3.1-8B5CF6?style=flat-square)
![Agent Skills](https://img.shields.io/badge/Agent_Skills-Standard-8B5CF6?style=flat-square)
![Claude Code](https://img.shields.io/badge/Claude_Code-Skill-D97706?style=flat-square&logo=anthropic&logoColor=white)
![Codex](https://img.shields.io/badge/Codex-Skill-10B981?style=flat-square&logo=openai&logoColor=white)

If memory loss is the root cause, let every AI agent be reborn with the First-Time Principle.

Keep every iteration as clean as the first design.

**Clarity. Simplicity. Economy. Objectivity. A willingness to challenge assumptions.**

Agents that support [Agent Skills](https://agentskills.io/specification) can read Pristine’s guidelines. Project installers for Codex, Claude Code and WorkBuddy provide automatic reminders and checks once you enable the hooks.

> Current version **v3.1** · See [CHANGELOG](CHANGELOG.md) for updates

---

## Philosophy

Skills are a stepping stone. AI will eventually learn the general abilities we can describe in a prompt.

Entropy will still be with us.

We can guide AI without fully controlling it. As a codebase evolves, it needs a steady force working against entropy.

**Less philosophy, more mechanical checks.**

## Goal

Keep AI-written software evolving without letting it deteriorate with each iteration.

We want to answer one question.

**Did this change make the codebase cleaner or more tangled?**

We started by guiding how AI works. Now we review what it produces. Our goal is to detect, track and prevent the buildup of disorder in software.

## Capabilities

- **Incremental audits** flag only issues introduced by the change under review.
- **Code review** surfaces duplication, leftover code, broken references and signs that rules have drifted apart.
- **Independent judgment** means checking assumptions, weighing counterexamples and tracing bugs to their cause.
- **Concise answers** lead with the conclusion and preserve important risks and uncertainties.

## Evidence

Nine prepared repo scenarios checking whether `--delta` catches what it should: **9/9 pass**.

- Clean changes stay silent; pre-existing issues aren't re-reported
- Patch signals, commented-out code, broken links, broken imports, duplicate sources all get flagged; merge conflicts block
- Reviewed dead code isn't raised again

Reproduce: `node --test tests/benchmark.test.js`

## Get started

### Automatic checks

Install Node.js and Git. Clone this repository or extract the Pristine package. From the Git project you want to check, run the command for your assistant. Replace `/path/to/pristine` with the local Pristine directory.

**Codex**

```sh
node "/path/to/pristine/scripts/install.js" codex
```

**Claude Code**

```sh
node "/path/to/pristine/scripts/install.js" claude
```

**WorkBuddy**

```sh
node "/path/to/pristine/scripts/install.js" workbuddy
```

Start the assistant from the project root. In Codex or Claude Code, check that `UserPromptSubmit`, `PostToolUse`, and `Stop` are enabled in `/hooks`. In Codex, review and trust all three hooks. In WorkBuddy, start a new project conversation. The installer configures only this project. The hooks remind the assistant of the principles when it receives a request, check edits when the tool provides a file path, and flag new issues for review before the task ends.

After the first response, check the timestamp and result of the latest review from the same repository.

```sh
node "/path/to/pristine/scripts/turn.js" --status
```

### Use the guidelines

Place the `pristine` folder containing [SKILL.md](SKILL.md) in your assistant’s skills directory. Copying the skill or pasting its text alone does not enable automatic checks.

### Run an audit

With Node.js and Git, compare the latest commit with its parent from the target repository. No agent is required.

```sh
node "/path/to/pristine/scripts/pristine-scan.js" --delta HEAD~1 HEAD
```

For impact analysis and API contract checks, run `npm install --prefix scripts --ignore-scripts` in the Pristine directory you use. Automatic checks and `--delta` work without this step.

---

**Changelog** → [CHANGELOG](CHANGELOG.md)
**Feedback** → [GitHub Issues](https://github.com/newbanser/pristine/issues)

---

By [白露 (Bailu)](https://github.com/bailu-agent). MIT License. Star it if it saved you one patch.
