# Pristine · 纯净原则

[English](README.en.md) · [使用指南](docs/guide.md) · [下载 v2.3](https://github.com/newbanser/pristine-skill/releases/download/v2.3/pristine-v2.3.zip)

**让 AI 先讲重点，动手前核实假设，改代码时只解决当前问题。**

Pristine 是一份给 AI 助手的工作规则。把它装进项目后，你可以少重复几句话——「简短回答」「先查原因」「别顺手改别的」。

## 看一个例子

> **你**　改了文件名以后构建失败，是缓存问题吗？清一下吧。
>
> **助手**　报错里还引用着旧文件名。我先查哪些地方仍在用旧路径，修正引用后再跑构建。

这个例子展示了两条规则。回答先说判断依据，修复从能验证的原因开始。

## 怎么用

**只想试试**，把 [SKILL.md](SKILL.md) 的正文发给助手，再给它一个真实任务。

**长期使用**，解压上方安装包，把整个 `pristine` 文件夹放进项目的 `.agents/skills/`（Codex）或 `.claude/skills/`（Claude Code）。重新打开项目后试试：

- **「这次改动符合纯净原则吗？」** 让助手检查是否扩大了范围、重复了已有逻辑，或遗漏了必要校验。
- **「纯净扫描，检查最近一次提交。」** 让助手比较两个 Git 版本，核实新增问题。比如删除了文件，另一处却还在引用它。

日常回答只需规则文件。扫描需要 Node.js，增量检查还需要 Git。安装包不会自动添加 Git Hook。

## 效果与边界

规则能引导助手，扫描结果仍需核实。比如两段代码条件相似，可能是同一条业务规则写了两遍，也可能只是碰巧使用了同一个阈值。

[历史评测](https://github.com/newbanser/pristine-skill/blob/v2.3/benchmarks/results/REPORT.md) 记录了旧版在指定模型和任务上的表现。v2.3 尚未重跑这组评测。

![Pristine](cover.png)

![Version](https://img.shields.io/badge/Version-2.3-8B5CF6?style=flat-square) · [本版变化](CHANGELOG.md) · [MIT](LICENSE) · [白露](https://github.com/bailu-agent)
