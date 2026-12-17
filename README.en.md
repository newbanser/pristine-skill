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

If memory loss is the root, let every AI agent rebirth follow the First-Time Principle.

Perhaps the only agent skill you need — your output, forever written as if for the first time. Pure, clear, economical, objective, adversarial.

Works with every agent that follows the Agent Skills standard: Claude Code, OpenAI Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode, Cline, Trae, and 40+ more.

> Current version **v3.0** · See [CHANGELOG](CHANGELOG.md) for updates

---

## Philosophy

A skill is a transitional artifact: whatever can be written into a prompt, AI will eventually learn on its own.
Three things are the exception: entropy, constraint without control, and a reverse force.
So Pristine carries less philosophy and more machinery — `--delta` only reports problems this change introduced.

## Goal

Keep AI-written software evolving without letting it deteriorate with each iteration.

We want to answer one question.

**Did this change make the codebase cleaner or more tangled?**

We started by guiding how AI works. Now we review what it produces. Our goal is to detect, track and prevent the buildup of disorder in software.

## Capabilities

- **Conclusion first**: short by default, the first line is the answer; risks and uncertainty stated plainly
- **Verify before acting**: question shaky premises, look for counter-evidence first; do only what the goal needs, ask when unsure, confirm before destructive operations
- **Six engineering laws**: fix root causes, comments explain why, leave no residue, deploy only what was reviewed, one rule in one place, no compatibility layer before launch
- **Checkable anytime**: say "纯净原则" to catch drift on the spot; "纯净扫描" runs the scripts — only new problems and unresolved ones are reported

## Evidence

Nine prepared repo scenarios checking whether `--delta` catches what it should: **9/9 pass**.

- Clean changes stay silent; pre-existing issues aren't re-reported
- Patch signals, commented-out code, broken links, broken imports, duplicate sources all get flagged; merge conflicts block
- Reviewed dead code isn't raised again

Reproduce: `node --test tests/benchmark.test.js`

## Get started in one minute

Just say this to your AI — it installs itself:

```
Help me install this skill: https://github.com/newbanser/pristine
```

Want to try before installing? Paste [`SKILL.md`](SKILL.md) as a prompt — you're in pristine mode immediately.

---

**Changelog** → [CHANGELOG](CHANGELOG.md)
**Feedback** → [GitHub Issues](https://github.com/newbanser/pristine/issues)

---

By [白露 (Bailu)](https://github.com/bailu-agent). MIT License. Star it if it saved you one patch.
