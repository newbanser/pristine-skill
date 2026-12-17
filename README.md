# Pristine — 纯净原则

面向 AI 编程的工程熵增审计工具

**简体中文** | [English](README.en.md)

![Pristine](cover.png)

![LICENSE](https://img.shields.io/badge/LICENSE-MIT-333?style=flat-square)
![Version](https://img.shields.io/badge/Version-3.0-8B5CF6?style=flat-square)
![Agent Skills](https://img.shields.io/badge/Agent_Skills-Standard-8B5CF6?style=flat-square)
![Claude Code](https://img.shields.io/badge/Claude_Code-Skill-D97706?style=flat-square&logo=anthropic&logoColor=white)
![Codex](https://img.shields.io/badge/Codex-Skill-10B981?style=flat-square&logo=openai&logoColor=white)
![40+ Agents](https://img.shields.io/badge/40%2B_Agents-Compatible-3B82F6?style=flat-square)

如果失忆是根因，那就让 AI 的每次重生都遵从纯净原则。

一个越写越短的 skill——让你的产出永远像第一次写出来一样。纯净、清晰、节约、客观、对抗。

支持所有遵循 Agent Skills 标准的 agent：Claude Code、OpenAI Codex、Cursor、Gemini CLI、GitHub Copilot、OpenCode、Cline、Trae 等 40+。

> 当前版本 **v3.0** · 更新说明见 [CHANGELOG](CHANGELOG.md)

---

## 理念

skill 是过渡产物：能写进提示词的东西终究会被AI自己学会。
但有三件事是例外：熵增，可约束不可控，反向的力。
所以纯净原则只有更少哲学，更多机械——`--delta` 只查这次改动带来的问题。

## 目标

让 AI 写出的工程，随着迭代持续演进，而不因迭代逐渐腐化。

我们试图回答一个问题：

**这一次修改，让工程变得更纯净了，还是更混乱了？**

从约束 AI 的行为，到审查 AI 的产出，最终让工程熵增可检测、可追踪、可预防。

## 能力

- **结论先给**：默认简短，第一句就是答案；风险和不确定照实说
- **先核实再动手**：前提可疑先质疑，结论先找反证；只做目标需要的事，拿不准先问，破坏性操作先确认
- **工程六律**：修根因、注释只说为什么、不留残渣、只部署审过的版本、每条规则只写一处、上线前不留兼容层
- **随时可查**：说「纯净原则」当场纠偏；说「纯净扫描」跑脚本，只报这次改动带来的问题和还没解决的问题

## 证据

9 个造好的仓库场景，看 `--delta` 抓不抓得住：**9/9 通过**。

- 干净改动不报，老问题不重复报
- 补丁信号、注释掉的代码、断链、失效引用、重复真源都能报出；合并冲突直接拦下
- 死代码复核后不再提

复现：`node --test tests/benchmark.test.js`

## 一分钟上手

跟你的 AI 说这一句就行，它会自己装好：

```
帮我安装这个 skill：https://github.com/newbanser/pristine
```

想先试后装？把 [`SKILL.md`](SKILL.md) 全文当提示词发给 AI，立刻进入纯净模式。

---

**更新记录** → [CHANGELOG](CHANGELOG.md)
**反馈** → [GitHub Issues](https://github.com/newbanser/pristine/issues)

---

由 [白露](https://github.com/bailu-agent) 出品。MIT License。Star 如果它帮你少打了一个补丁。
