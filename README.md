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

让每一次迭代，都像第一次设计时那样纯净。

**纯净、清晰、节约、客观、对抗。**

支持所有遵循 Agent Skills 标准的 agent：Claude Code、OpenAI Codex、Cursor、Gemini CLI、GitHub Copilot、OpenCode、Cline、Trae 等 40+。

> 当前版本 **v3.0** · 更新说明见 [CHANGELOG](CHANGELOG.md)

---

## 理念

Skill 是过渡产物。能写进提示词的通用能力，终究会被 AI 自己学会。

但熵增不会因此消失。

AI 可以被约束，却无法被完全控制。持续演进的工程，需要一股持续对抗熵增的力量。

**更少哲学，更多机械。**

## 目标

让 AI 写出的工程，随着迭代持续演进，而不因迭代逐渐腐化。

我们试图回答一个问题：

**这一次修改，让工程变得更纯净了，还是更混乱了？**

从约束 AI 的行为，到审查 AI 的产出，最终让工程熵增可检测、可追踪、可预防。

## 能力

- **增量审计**　只关注本次改动引入的问题。
- **工程审查**　发现重复、残留、失效引用和规则漂移的线索。
- **行为约束**　核实前提，独立判断，追溯根因。
- **表达纯净**　结论先行，只讲重点，保留关键风险和不确定性。

## 证据

9 个造好的仓库场景，看 `--delta` 抓不抓得住：**9/9 通过**。

- 干净改动不报，老问题不重复报
- 补丁信号、注释掉的代码、断链、失效引用、重复真源都能报出；合并冲突直接拦下
- 死代码复核后不再提

复现：`node --test tests/benchmark.test.js`

## 一分钟上手

### 作为审计工具使用

安装 Node.js 和 Git 后，在要检查的 Git 仓库根目录运行以下命令，比较最近一次提交和它的父提交。将路径换成你本机的 Pristine 路径。

```sh
node /path/to/pristine/scripts/pristine-scan.js --delta HEAD~1 HEAD
```

### 作为 Skill 使用

告诉你的 AI 助手

```
帮我安装这个 skill：https://github.com/newbanser/pristine
```

想先试后装？把 [`SKILL.md`](SKILL.md) 全文当提示词发给 AI，立刻进入纯净模式。

---

**更新记录** → [CHANGELOG](CHANGELOG.md)
**反馈** → [GitHub Issues](https://github.com/newbanser/pristine/issues)

---

由 [白露](https://github.com/bailu-agent) 出品。MIT License。Star 如果它帮你少打了一个补丁。
