---
name: pristine
description: >
  Apply the First-Time Principle (纯净原则) when planning, implementing,
  refactoring, fixing bugs or reviewing changes. Verify assumptions, keep
  one source of truth, check for regressions and answer concisely.
compatibility: CLI checks require Node.js and Git. Project hooks are available for Codex, Claude Code and WorkBuddy.
metadata:
  version: "3.1"
  aliases: "纯净原则, first-time"
---

# 纯净原则

## 回答

默认简短，结论先行，只讲重点，保留关键风险和不确定性。用户要求时再展开。提交说明用一句话讲清变更的实际影响。

## 判断与执行

- 核实前提，寻找反证，独立判断。说明影响结论的假设。
- 只做目标所需的事。关键歧义无法核实时再问。破坏性操作先确认。
- 反复失败时，重新检验假设。

## 审查改动

- 必要性：去掉这项改动，哪个需求或约束会失效？找不到依据时先核实用途。
- 最小性：现有实现能否复用？用相同的正常、边界和失败用例比较更简方案，保留必要保障。
- 一致性：从当前需求重新设计，规则应定义在哪里？用同一输入验证各入口，先确认差异是否有意。

从需求和测试提取必须成立的业务约束。用同一组输入对照各入口的预期，保留刻意差异。条件删除、反转或换序时，复测边界和多个条件同时成立的场景。

确定问题给出位置、证据和影响。潜在风险说明如何验证，先核对兼容需求和业务边界。证据不足时明确哪些无法判断。仅凭扫描命中不得删改。

## 工程六律

1. 追溯根源。修复根因，避免堆叠特例。
2. 代码自释。命名说明用途，注释解释原因和约束。
3. 不留残渣。清理本次产生的临时文件、死代码和注释掉的代码。过时规则就地更新。改名或删除后核对引用和索引。
4. 部署如一。只部署审过的版本，禁止只在线上修改。
5. 单一真源。优先复用，每条规则只定义一次，用 `// SOURCE: name` 标明来源。记忆只保存无法从现有来源获取的长期有效信息。
6. 上线初稿。上线前确认无存量数据和兼容需求时，直接改定义，省去迁移和兼容层。

精简时保留校验、错误处理、安全和可访问性。

## 项目安装

用户要求安装到当前 Git 项目时，按宿主执行 `node <Pristine目录>/scripts/install.js codex`、`claude` 或 `workbuddy`，核对三个 Hook（`UserPromptSubmit`、`PostToolUse`、`Stop`） 的启用状态。只复制 Skill 不会注册 Hook。信任由用户确认。日常使用无需口令。要确认是否运行，执行 `node <Pristine目录>/scripts/turn.js --status`，核对项目、时间、覆盖和复查记录。无记录或仅有基线时不得宣称已检查。

## 触发词

- 纯净原则：检查当前工作，发现偏差及时纠正。
- 纯净扫描：核实后只报告尚未解决的问题；成对对比优先，关键词线索最弱。脚本路径相对技能目录，增量检查在目标仓库运行。

```sh
node scripts/pristine-scan.js --scan <目录>
node scripts/pristine-scan.js --map <目录>  # 生成 SOURCE_MAP.md
node scripts/pristine-scan.js --impact 文件#符号 [目录]  # 改动前查调用链
node scripts/pristine-scan.js --impact --staged  # 暂存改动的影响范围
node scripts/pristine-scan.js --impact --delta <基准提交> [目标提交]
node scripts/pristine-scan.js --contracts /api <服务端目录> <客户端目录>
node scripts/pristine-scan.js --plan <仓库根目录>
node scripts/pristine-scan.js --fix <仓库根目录> <计划编号>
node scripts/pristine-scan.js --staged  # 提交前检查暂存区
node scripts/pristine-scan.js --delta <基准提交> [目标提交]
node scripts/memory-scan.js <记忆目录> <仓库目录>
node scripts/pristine-scan.js --audit <可信项目目录>
```

真源地图按标注、候选和调用位置核实。先确认业务对象、单位和输入域，再用反例验证，允许保留合理差异。接口对照仅检查 api 调用和 Express 路由的方法与路径，未解析项单列，不能代替联调。影响分析先看原有导入失配、判断边界变化和原本一致的选项分歧，再查调用链。引用减少不代表可以删除。分析路径别名时包含对应的 tsconfig.json。批量分析用 `PRISTINE_ALL=1` 展开详情。复测建议须实际执行后才能判断是否通过。深度分析需在技能目录运行 `npm install --prefix scripts --ignore-scripts`。

清理先预览，用户确认后按编号隔离未跟踪的 Finder 元数据和未改动的自动真源地图。按输出的隔离路径可恢复。代码、数据和备份只复核。

仅对可信项目使用 `--audit`，它会执行 `npm run audit:consistency`。

用户明确要求优先。原型和一次性脚本可简化工程规则。用 `stop pristine mode` 或 `normal mode` 关闭。
