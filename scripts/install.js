// Run once in a target Git repository. Never change global settings or trust.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { snapshot, cacheDir } = require('./turn')

function install(host) {
  if (!['codex','claude','workbuddy'].includes(host)) throw Error('用法：node scripts/install.js codex|claude|workbuddy')
  const root = execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trimEnd()
  const codex = host === 'codex'
  const workbuddy = host === 'workbuddy'
  const base = codex ? '.agents' : workbuddy ? '.workbuddy' : '.claude'
  const skill = base+'/skills/pristine'
  const config = codex ? '.codex/hooks.json' : workbuddy ? '.workbuddy/settings.json' : '.claude/settings.json'
  const command = host === 'claude' ? 'node "$CLAUDE_PROJECT_DIR/'+skill+'/scripts/turn.js"' :
    'node "$(git rev-parse --show-toplevel)/'+skill+'/scripts/turn.js"'
  function target(rel) {
    let file = root
    for (const part of rel.split('/')) {
      file = path.join(file,part)
      if (fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('保留已有链接，未安装：'+file)
    }
    return file
  }
  const settings = target(config)
  const original = fs.existsSync(settings) ? fs.readFileSync(settings,'utf8') : '{}'
  const data = JSON.parse(original)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('配置格式无效')
  data.hooks ??= {}
  if (typeof data.hooks !== 'object' || Array.isArray(data.hooks)) throw Error('hooks 配置格式无效')
  let changed = false
  for (const name of ['UserPromptSubmit','PostToolUse','Stop']) {
    const groups = data.hooks[name] ??= []
    const commands = groups.flatMap(group => group.hooks.map(h=>h.command))
    if (commands.includes(command)) continue
    if (commands.some(c=>c?.includes('pristine/turn.js'))) throw Error('已有项目专用 Hook，保留现有安装')
    groups.push({hooks:[{type:'command',command,timeout:5}]})
    changed = true
  }
  const source = path.resolve(__dirname,'..')
  const files = ['SKILL.md','LICENSE',...['install.js','turn.js','pristine-scan.js','delta.js','impact.js','source-marker.js','scan-rules.js',
    'contracts.js','source-map.js','memory-scan.js','package.json'].map(f=>'scripts/'+f)]
  const missing = []
  for (const rel of files) {
    const dest = target(skill+'/'+rel)
    const bytes = fs.readFileSync(path.join(source,rel))
    if (!fs.existsSync(dest)) missing.push([dest,bytes])
    else if (!fs.readFileSync(dest).equals(bytes)) throw Error('保留已有不同版本，请先核对：'+dest)
  }
  for (const [file,bytes] of missing) {
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,bytes,{flag:'wx'})
  }
  if (changed) {
    fs.mkdirSync(path.dirname(settings),{recursive:true})
    const tmp = settings+'.'+process.pid
    fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
    fs.renameSync(tmp,settings)
  }
  fs.mkdirSync(cacheDir(),{recursive:true,mode:0o700})
  snapshot(root,cacheDir())
  const done = {codex:'请在 /hooks 审阅并信任两个 Hook。',claude:'请重启项目会话并检查 /hooks。',
    workbuddy:'请新开一个 WorkBuddy 会话，确认系统提醒和 .workbuddy/settings.json 的 hooks 生效。'}
  console.log('Pristine 已配置到 '+root+'。'+done[host])
}

try { install(process.argv[2]) }
catch (e) { console.error(e.message); process.exitCode=1 }
