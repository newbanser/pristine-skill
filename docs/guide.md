# 纯净原则使用指南

[首页](../README.md) · [完整规则](../SKILL.md)

## 选择用法

| 你的目标 | 怎么做 |
| --- | --- |
| 让回答简短、让改动聚焦 | 把 SKILL.md 正文发给助手，或安装技能 |
| 复核当前方案 | 问「这符合纯净原则吗？」 |
| 找出本次提交新增的问题 | 说「纯净扫描，检查最近一次提交」，或运行下方增量命令 |
| 排查整个目录的历史问题 | 指定要扫描的目录 |

## 安装和升级

从 [GitHub Releases](https://github.com/newbanser/pristine-skill/releases) 下载 `pristine-v2.3.zip`，解压后将 `pristine` 放进项目的技能目录。确认最终路径是 `.agents/skills/pristine/SKILL.md`（Codex）或 `.claude/skills/pristine/SKILL.md`（Claude Code），避免重复嵌套。

如果旧版配置过会话监控，先移除调用 `session-watch.js` 的 Hook。保留自己改过的文件，再替换旧目录并重新打开项目。新版不会监控或重置会话。

## 运行扫描

下列命令从目标仓库根目录执行，使用 Node.js 和 Git。Claude Code 用户把第一行的 `.agents` 换成 `.claude`。脚本也可以放在仓库外，把变量改为绝对路径即可。

```sh
scripts=.agents/skills/pristine/scripts
node "$scripts/pristine-scan.js" --delta HEAD~1 HEAD
```

这条命令比较最后一次提交和它的父提交，不含未提交改动。检查整个分支时，把两个版本换成共同祖先和分支头。只有一次提交时用 `--delta EMPTY HEAD`。

### 怎么读增量结果

- **退出码 0**　没有新增拦截项。仍可能有需要复核的提示。
- **退出码 1**　发现新增的合并冲突标记或无法解析的 package.json。修复后重新检查。
- **退出码 2**　检查没能完成。先确认当前目录是 Git 仓库，且本地有两个版本的对象。

默认显示前 20 条提醒和所有拦截项。在命令前加 `PRISTINE_ALL=1` 可查看全部。确认误报后，可在仓库根目录的 `.pristine-reviewed` 中每行写一个提示编号、空格和理由，随变更提交。拦截项不能豁免。

扫描会检查常见脚本、SQL、Markdown 和 JSON，跳过依赖、构建目录、二进制及超过 2 MiB 的文件。它按路径检查相对导入和 Markdown 链接，无法解析所有别名和动态加载。重复代码按六行有效内容匹配。相似条件只比较带常量的复合判断，是否属于同一条业务规则需要结合上下文判断。

### 其他检查

把示例目录换成项目的实际路径。全量扫描和记忆扫描只提供线索，不会自动修改文件。

```sh
# 查找残留、补丁、疑似未使用的定义和重复的 SOURCE 标记
node "$scripts/pristine-scan.js" src

# 检查记忆中的路径、删除声明和可能过时的数字
node "$scripts/memory-scan.js" docs .
```

如果项目已有 `audit:consistency`，可显式运行 `node "$scripts/pristine-scan.js" --audit .`。它会执行项目的 npm 脚本，仅用于可信仓库。普通扫描和 Git 增量检查都不会执行被检查项目的代码。
