# Pristine — 纯净原则

面向 AI 编程的工程熵增审计工具

**简体中文** | [English](README.en.md)

![Pristine](cover.png)

![LICENSE](https://img.shields.io/badge/LICENSE-MIT-333?style=flat-square)
![Version](https://img.shields.io/badge/Version-3.1-8B5CF6?style=flat-square)
![Agent Skills](https://img.shields.io/badge/Agent_Skills-Standard-8B5CF6?style=flat-square)
![Claude Code](https://img.shields.io/badge/Claude_Code-Skill-D97706?style=flat-square&logo=anthropic&logoColor=white)
![Codex](https://img.shields.io/badge/Codex-Skill-10B981?style=flat-square&logo=openai&logoColor=white)

如果失忆是根因，那就让 AI 的每次重生都遵从纯净原则。

让每一次迭代，都像第一次设计时那样纯净。

**纯净、清晰、节约、客观、对抗。**

支持 [Agent Skills](https://agentskills.io/specification) 的助手可读取纯净原则。自动提醒与收尾检查目前提供 Codex、Claude Code 和 WorkBuddy 项目安装器，需在宿主中启用 Hook。

> 当前版本 **v3.1** · 更新说明见 [CHANGELOG](CHANGELOG.md)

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

## 上手

### 自动检查

准备好 Node.js 和 Git，克隆本仓库或解压 Pristine 安装包。在要检查的 Git 项目中，按所用助手选择一条命令。将 `/path/to/pristine` 换成 Pristine 的实际路径。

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

安装后从项目根目录启动助手。在 Codex 或 Claude Code 的 `/hooks` 中确认 `UserPromptSubmit`、`PostToolUse` 和 `Stop` 已启用。Codex 还需审阅并信任这三个 Hook。使用 WorkBuddy 时，请新开一个项目会话。安装仅对当前项目生效。助手收到请求时会得到提醒，编辑工具提供文件路径时会检查改动，收尾时会检查新增问题并按需复核。

首次对话结束后，在同一仓库查看最近一次检查的时间和结果。

```sh
node "/path/to/pristine/scripts/turn.js" --status
```

### 仅使用原则

将含有 [SKILL.md](SKILL.md) 的 `pristine` 文件夹放入助手的技能目录。单独复制 Skill 或粘贴提示词不会启用自动检查。

### 手动审计

有 Node.js 和 Git 就能独立运行。在目标仓库比较最近一次提交与它的父提交。

```sh
node "/path/to/pristine/scripts/pristine-scan.js" --delta HEAD~1 HEAD
```

影响分析和接口对照需要额外依赖。在实际使用的 Pristine 目录运行 `npm install --prefix scripts --ignore-scripts` 即可。自动检查和 `--delta` 无需这一步。

---

**更新记录** → [CHANGELOG](CHANGELOG.md)
**反馈** → [GitHub Issues](https://github.com/newbanser/pristine/issues)

---

由 [白露](https://github.com/bailu-agent) 出品。MIT License。Star 如果它帮你少打了一个补丁。
