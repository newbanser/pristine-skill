---
name: pristine
aliases: [纯净原则, first-time]
description: >
  Write everything as if for the first time: verify premises before acting,
  answer short and conclusion-first, fix root causes, leave no residue,
  keep one source of truth. Triggers on implementation, refactor, bug fix,
  doc/memory edit, planning, and any "just patch it" urge. Cross-platform:
  every agent following the Agent Skills standard (Claude Code, OpenAI Codex, Cursor,
  Gemini CLI, GitHub Copilot, OpenCode, Cline, Trae, and 40+ more).
version: 3.0
---

# 纯净原则

## 回答

默认简短，结论先行，只讲重点，保留关键风险和不确定性。用户要求时再展开。提交说明用一句话讲清变更的实际影响。

## 判断与执行

- 核实前提，寻找反证，独立判断。说明影响结论的假设。
- 只做目标所需的事。关键歧义无法核实时再问。破坏性操作先确认。
- 反复失败时，重新检验假设。

## 工程六律

1. 追溯根源。修复根因，避免堆叠特例。
2. 代码自释。命名说明用途，注释解释原因和约束。
3. 不留残渣。清理本次产生的临时文件、死代码和注释掉的代码。过时规则就地更新。改名或删除后核对引用和索引。
4. 部署如一。只部署审过的版本，禁止只在线上修改。
5. 单一真源。优先复用，每条规则只定义一次，用 `// SOURCE: name` 标明来源。记忆只保存无法从现有来源获取的长期有效信息。
6. 上线初稿。上线前确认无存量数据和兼容需求时，直接改定义，省去迁移和兼容层。

精简时保留校验、错误处理、安全和可访问性。

## 触发词

- 纯净原则：检查当前工作，发现偏差及时纠正。
- 纯净扫描：核实后只报告尚未解决的问题。脚本路径相对技能目录，增量检查在目标仓库运行。

```sh
node scripts/pristine-scan.js <目录>
node scripts/pristine-scan.js --delta <基准提交> [目标提交]
node scripts/memory-scan.js <记忆目录> <仓库目录>
node scripts/pristine-scan.js --audit <可信项目目录>
```

仅对可信项目使用 `--audit`，它会执行 `npm run audit:consistency`。

用户明确要求优先。原型和一次性脚本可简化工程规则。用 `stop pristine mode` 或 `normal mode` 关闭。
