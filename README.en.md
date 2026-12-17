# Pristine — The First-Time Principle

Engineering Entropy Auditor for AI-assisted development

[简体中文](README.md) | **English**

![Pristine](cover.png)

![LICENSE](https://img.shields.io/badge/LICENSE-MIT-333?style=flat-square)
![Version](https://img.shields.io/badge/Version-3.0-8B5CF6?style=flat-square)
![Agent Skills](https://img.shields.io/badge/Agent_Skills-Standard-8B5CF6?style=flat-square)
![Claude Code](https://img.shields.io/badge/Claude_Code-Skill-D97706?style=flat-square&logo=anthropic&logoColor=white)
![Codex](https://img.shields.io/badge/Codex-Skill-10B981?style=flat-square&logo=openai&logoColor=white)
![40+ Agents](https://img.shields.io/badge/40%2B_Agents-Compatible-3B82F6?style=flat-square)

If memory loss is the root cause, let every AI agent be reborn with the First-Time Principle.

Keep every iteration as clean as the first design.

**Clarity. Simplicity. Economy. Objectivity. A willingness to challenge assumptions.**

Works with every agent that follows the Agent Skills standard: Claude Code, OpenAI Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode, Cline, Trae, and 40+ more.

> Current version **v3.0** · See [CHANGELOG](CHANGELOG.md) for updates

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

## Get started in one minute

### Run an audit

With Node.js and Git installed, run this from the root of the repository you want to check. Replace the example path with your local path to Pristine. This compares the latest commit with its parent.

```sh
node /path/to/pristine/scripts/pristine-scan.js --delta HEAD~1 HEAD
```

### Use Pristine as a skill

Ask your AI assistant to install Pristine.

```
Help me install this skill: https://github.com/newbanser/pristine
```

Want to try before installing? Paste [`SKILL.md`](SKILL.md) as a prompt — you're in pristine mode immediately.

---

**Changelog** → [CHANGELOG](CHANGELOG.md)
**Feedback** → [GitHub Issues](https://github.com/newbanser/pristine/issues)

---

By [白露 (Bailu)](https://github.com/bailu-agent). MIT License. Star it if it saved you one patch.
