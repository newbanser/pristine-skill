# Pristine · The First-Time Principle

[简体中文](README.md) · [Download v2.3](https://github.com/newbanser/pristine-skill/releases/download/v2.3/pristine-v2.3.zip)

**Get the answer first. Check assumptions before acting. Keep code changes focused.**

Pristine gives your AI assistant a set of working rules so you can spend less time repeating “keep it short,” “check the cause,” and “leave unrelated code alone.”

## A typical exchange

> **You**  The build broke after I renamed a file. Could it be the cache? Clear it.
>
> **Assistant**  The error still points to the old filename. I’ll check for stale imports, fix them and rerun the build.

The assistant leads with the evidence and chooses a fix it can verify.

## Try it

Paste the body of [SKILL.md](SKILL.md) into a conversation and give your assistant a real task. The rules are written in Chinese. You can ask for replies in English.

For ongoing use, unzip the download and place the entire `pristine` folder under your project’s `.agents/skills/` for Codex or `.claude/skills/` for Claude Code. Reopen the project and try these prompts.

- **“Review this change against the Pristine rules.”** Look for unnecessary scope, duplicate logic and missing validation.
- **“Run a Pristine scan on the last commit.”** Compare Git snapshots and investigate new findings, such as an import left behind after a deletion.

The rules work on their own. Optional scans require Node.js. Incremental checks also require Git. Installation adds no Git hooks.

## Check a commit yourself

With the skill installed under `.agents/skills/`, run this from the repository root.

```sh
node .agents/skills/pristine/scripts/pristine-scan.js --delta HEAD~1 HEAD
```

Exit code 1 flags new conflict markers or invalid package.json files. Code 2 means the scan could not finish. Other findings need review. Similar conditions can express different business rules.

[Historical benchmarks](https://github.com/newbanser/pristine-skill/blob/v2.3/benchmarks/results/REPORT.md) cover an earlier version on specific tasks and one model. We have not repeated them for v2.3.

![Pristine](cover.png)

![Version](https://img.shields.io/badge/Version-2.3-8B5CF6?style=flat-square) · [Release notes](https://github.com/newbanser/pristine-skill/releases/tag/v2.3) · [MIT](LICENSE) · [Bailu](https://github.com/bailu-agent)
