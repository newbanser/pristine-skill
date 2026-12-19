// Local turn review. Cache metadata, positions and fingerprints, never prompts or source text.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { checkable, blockers, reviewLogic, relativeReferences, resolves, inspect } = require('./delta')
const { SOURCE_RE } = require('./source-marker')
const { DEF_RE, COMMENTED_CODE_RE } = require('./scan-rules')
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const reminder = '纯净原则：核实真源，最小改动，自检后简答。'
const cacheDir = () => path.join(os.tmpdir(),'pristine-'+(process.getuid?.() ?? hash(os.homedir())))

function save(file, data) {
  const tmp = file+'.'+process.pid
  fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'})
  fs.renameSync(tmp,file)
}
function read(file,fallback) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : fallback
}

function facts(file,text,paths) {
  if (text.includes('\0')) return {skipped:true}
  const issues = blockers(file,text).map(i=>[i.kind,i.line,hash(i.text),true])
  const refs = [], missing = [], markers = []
  reviewLogic(text,file,(kind,at)=>issues.push([kind,at.line,hash(at.text),false]),new Map())
  relativeReferences(file,text,(target,line)=>{
    const candidates = []
    const found = resolves({has(p) { candidates.push(hash(p)); return paths.has(p) }},file,target)
    if (found) refs.push(candidates.at(-1))
    else {
      missing.push(...candidates)
      issues.push(['相对引用失效',line,hash(target),false])
    }
  })
  if (text.includes('SOURCE:')) text.split('\n').forEach((s,i)=>{
    const m = s.match(SOURCE_RE)
    if (m) markers.push([hash(m[1]),i+1])
  })
  return {issues,refs,missing,markers}
}

function snapshot(root,dir) {
  if (!fs.existsSync(path.join(root,'.git'))) throw Error('项目根目录缺少 Git 元数据')
  const cache = path.join(dir,hash([root,3])+'.index')
  const known = read(cache,{})
  const list = execFileSync('git',['ls-files','-coz','--exclude-standard'],{
    cwd:root,encoding:'utf8',timeout:2000,maxBuffer:16*1024*1024
  })
  const paths = new Set(list.split('\0').filter(Boolean).sort())
  const items = [], next = {}, stamps = {}, issues = new Map(), sources = new Map(), fileByKey = {}, texts = new Map()
  let scanned = 0, skipped = 0
  for (const file of paths) {
    const stat = fs.lstatSync(path.join(root,file),{throwIfNoEntry:false})
    if (!stat?.isFile()) { paths.delete(file); continue }
    if (!checkable(file)) continue
    const key = hash(file)
    fileByKey[key] = file
    const stamp = hash([file,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs])
    stamps[key] = stamp
    if (stat.size > 2*1024*1024) { skipped++; continue }
    items.push({file,stamp})
  }
  const names = new Set([...paths].map(hash))
  let dirty = false
  for (const {file,stamp} of items) {
    let entry = known[stamp]
    if (!entry || (!entry.skipped && (entry.refs.some(k=>!names.has(k)) ||
        (entry.missing.some(k=>names.has(k)))))) {
      scanned++
      const text = fs.readFileSync(path.join(root,file),'utf8')
      texts.set(file,text)
      entry = facts(file,text,paths)
      dirty = true
    }
    next[stamp] = entry
    if (entry.skipped) { skipped++; continue }
    const counts = new Map()
    function report(kind,line,id,hard) {
      const key = hash([file,kind,id])
      const count = (counts.get(key) || 0) + 1
      counts.set(key,count)
      issues.set(key+':'+count,{hard,label:kind+' '+JSON.stringify(file)+':'+line})
    }
    for (const issue of entry.issues) report(...issue)
    for (const [marker,line] of entry.markers) {
      if (sources.has(marker)) report('重复真源（另见 '+JSON.stringify(sources.get(marker))+'）',line,marker,false)
      else sources.set(marker,file)
    }
  }
  if (dirty || Object.keys(known).length !== items.length) save(cache,next)
  return {stamps,issues,scanned,skipped,fileByKey,texts,paths}
}

// Cross-file verdicts (copy-paste blocks, drifted thresholds) only show up when comparing
// files, so the end-of-turn gate runs delta's inspect over the tree but keeps only rows
// that touch a file this session changed and only lines the diff actually added.
const CROSS_KINDS = new Set(['同名常量异值', '判断边界不同', '同名定义', '相似业务条件', '重复代码'])
function changedFilesBetween(before, stamps, fileByKey) {
  const keys = new Set([...Object.keys(before), ...Object.keys(stamps)])
  const changed = [...keys].filter(k => before[k] !== stamps[k])
  return { count: changed.length, files: changed.map(k => fileByKey[k]).filter(Boolean) }
}
function addedLineMap(root, files) {
  try {
    const out = execFileSync('git', ['diff', '-U0', '--no-color', '--', ...files],
      { cwd: root, encoding: 'utf8', timeout: 2000, maxBuffer: 8 * 1024 * 1024 })
    const map = new Map()
    let file = null
    for (const line of out.split('\n')) {
      if (line.startsWith('+++ b/')) { file = line.slice(6); map.set(file, new Set()); continue }
      const m = file && line.match(/^@@ -[^ ]+ \+(\d+)(?:,(\d+))? @@/)
      if (!m) continue
      const start = Number(m[1]), count = m[2] === undefined ? 1 : Number(m[2])
      for (let n = start; n < start + count; n++) map.get(file).add(n)
    }
    return map
  } catch { return null }
}
function crossFindings(root, files, texts) {
  if (!files.length) return []
  const list = execFileSync('git', ['ls-files', '-coz', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', timeout: 2000, maxBuffer: 16 * 1024 * 1024 }).split('\0').filter(Boolean)
  const paths = new Set(list), seen = new Map()
  for (const file of files) {
    if (!checkable(file)) continue
    let text = texts.get(file)
    if (text === undefined) {
      try {
        const stat = fs.lstatSync(path.join(root, file))
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue
        text = fs.readFileSync(path.join(root, file), 'utf8')
      } catch { continue }
    }
    seen.set(file, text)
  }
  const found = inspect({ paths, files: seen }, { RULES: [], DEF_RE, COMMENTED_CODE_RE })
  const changed = new Set(files), lines = addedLineMap(root, files), picked = new Map()
  for (const f of found.values()) {
    if (!CROSS_KINDS.has(f.kind)) continue
    if (!changed.has(f.file) && !files.some(p => f.detail.includes(p + ':'))) continue
    const touched = lines?.get(f.file)
    if (touched && !touched.has(f.line)) continue
    picked.set(f.id, { hard: false, label: f.kind + ' ' + JSON.stringify(f.file) + ':' + f.line + ' ' + f.detail })
  }
  return [...picked.values()]
}

// Mid-turn gate: right after a file edit, report issues that edit introduced in that file.
function runEdit(event,root,dir) {
  try {
    const input = event.tool_input || {}
    const file = input.file_path
    if (typeof file !== 'string' || !event.session_id) return {}
    // Tool payloads may use a symlinked path (/tmp vs /private/tmp); compare real paths.
    let rootReal = root, fileReal = file
    try { rootReal = fs.realpathSync(root) } catch {}
    try { fileReal = fs.realpathSync(file) } catch {}
    const rel = path.relative(rootReal,fileReal).split(path.sep).join('/')
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !checkable(rel)) return {}
    const state = path.join(dir,hash([root,event.session_id]))
    const start = read(state,null)
    const base = new Set((start?.baseline || []).map(k=>k.split(':')[0]))
    const {paths} = snapshot(root,dir)
    const text = fs.readFileSync(path.join(root,rel),'utf8')
    const labels = []
    for (const [kind,line,id,hard] of facts(rel,text,paths).issues) {
      if (!base.has(hash([rel,kind,id]))) labels.push(kind+' '+JSON.stringify(rel)+':'+line)
    }
    if (!labels.length) return {}
    return {systemMessage:'纯净检查：'+labels.slice(0,3).join('、')+(labels.length>3?' 等 '+labels.length+' 项':'')+'。仅核实本次引入且有证据的问题。'}
  } catch { return {} }
}

function status(root,dir=cacheDir()) {
  return read(path.join(dir,hash(root)+'.status'),{state:'未找到记录'})
}
function record(root,dir,entry) {
  const last = status(root,dir)
  const current = {...entry,at:new Date().toISOString()}
  save(path.join(dir,hash(root)+'.status'),{...current,lastChange:entry.changed ? current : last.lastChange})
}
function run(event,root,dir,completed) {
  const {hook_event_name:name,session_id:session} = event
  if (!session || !['UserPromptSubmit','Stop','PostToolUse'].includes(name)) return {}
  if (name === 'PostToolUse') return runEdit(event,root,dir)
  const state = path.join(dir,hash([root,session]))
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const sessionKey = hash(session).slice(0,12)
  if (name === 'UserPromptSubmit') {
    // WorkBuddy submits Stop feedback as another prompt within the same generation.
    // Preserve the original baseline even if the retry leaves the fault untouched.
    const generation = event.generation_id ? hash(event.generation_id) : undefined
    if (generation && read(state,null)?.generation === generation) return {}
    const {stamps,issues} = snapshot(root,dir)
    save(state,{generation,stamps,baseline:[...issues.keys()]})
    record(root,dir,{sessionKey,state:'已建立基线，等待收尾'})
    return {hookSpecificOutput:{hookEventName:name,additionalContext:reminder}}
  }
  const start = read(state,null)
  if (!start) {
    record(root,dir,{sessionKey,state:'未完成：缺少基线'})
    return {}
  }
  const {stamps,issues,scanned,skipped,fileByKey,texts} = snapshot(root,dir)
  const deltaFiles = changedFilesBetween(start.stamps, stamps, fileByKey)
  const changed = deltaFiles.count
  const previous = new Set(start.baseline)
  const added = [...issues].filter(([key])=>!previous.has(key)).map(([,item])=>item)
    .concat(crossFindings(root, deltaFiles.files, texts))
  const errors = added.filter(i=>i.hard).length
  const retry = added.length && !start.retried && !event.stop_hook_active
  record(root,dir,{sessionKey,changed,scanned,skipped,errors,review:added.length-errors,
    state:retry?'已请求复核':added.length?'仍有待核实项':skipped?'部分覆盖':changed?'已检查':'检查范围内无变化',
    rechecked:!!start.retried,initial:start.retried})
  if (retry) {
    save(state,{...start,retried:{errors,review:added.length-errors}})
    const labels = added.sort((a,b)=>Number(b.hard)-Number(a.hard)).slice(0,4).map(i=>i.label)
    return {decision:'block',reason:'纯净复核：新增 '+errors+' 项明确异常，'+(added.length-errors)+' 项待核实。'+
      labels.join('、')+'。仅修复自己引入且有证据的问题，保留合理差异。无法确认时说明原因。'}
  }
  if (completed) completed.push(state)
  else fs.unlinkSync(state)
  return added.length ? {systemMessage:'纯净复核仍有 '+added.length+' 项待核实，已停止自动重试。'} : {}
}

// The launcher supplies explicit roots. Never accept project paths from prompt text.
function dispatch(event,roots,dir) {
  const output = {}, reasons = [], warnings = [], completed = []
  if (event.hook_event_name === 'UserPromptSubmit')
    output.hookSpecificOutput = {hookEventName:'UserPromptSubmit',additionalContext:reminder}
  for (const root of new Set(roots)) {
    const project = path.basename(root)
    try {
      const result = run(event,root,dir,completed)
      if (result.decision === 'block') reasons.push(project+' · '+result.reason)
      if (result.systemMessage) warnings.push(project+' · '+result.systemMessage)
    } catch (err) {
      try { record(root,dir,{state:'未完成',error:err.code || '输入异常'}) } catch {}
      warnings.push(project+' 检查未完成')
    }
  }
  if (reasons.length) {
    output.decision = 'block'
    output.reason = reasons.join('\n')
  }
  // A retry is shared by all roots. Keep even the unchanged roots' baselines until the final Stop.
  if (!reasons.length) for (const file of completed) fs.rmSync(file,{force:true})
  if (warnings.length) output.systemMessage = warnings.join('，')
  return output
}

function main(root) {
  try {
    const event = JSON.parse(fs.readFileSync(0,'utf8'))
    console.log(JSON.stringify(dispatch(event,Array.isArray(root)?root:[root],cacheDir())))
  } catch (err) {
    console.log(JSON.stringify({systemMessage:'纯净检查未完成，请手动复核本轮改动。'}))
  }
}
if (require.main === module) {
  if (process.argv[2] === '--status') {
    const cwd = fs.realpathSync(process.argv[3] || '.')
    let root = cwd
    try { root = execFileSync('git',['rev-parse','--show-toplevel'],{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trimEnd() } catch {}
    console.log(JSON.stringify(status(root),null,2))
  }
  else if (process.argv[2] === '--roots') {
    const roots = JSON.parse(fs.readFileSync(process.argv[3],'utf8'))
    if (!Array.isArray(roots) || !roots.length || !roots.every(p=>typeof p==='string' && path.isAbsolute(p))) throw Error('项目清单无效')
    main(roots)
  } else main(path.resolve(__dirname,'../../../..'))
}
module.exports = {run,main,dispatch,cacheDir,snapshot,status}
