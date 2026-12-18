// Reverse edges represent possible effects, not proof of a runtime regression.
const path = require('node:path')
const { compiler, analyze, counterexample } = require('./source-map')
const { snapshot, revisions } = require('./delta')

function trace(root) {
  const queue = [{ record:root, chain:root.name, depth:0 }]
  const seen = new Set([root]), results = [], tests = new Set()
  for (const {record,chain,depth} of queue) {
    for (const {caller, at, call} of record.edges) {
      const next = chain+' → '+(caller?.name || '使用点')
      const file = at.slice(0,at.lastIndexOf(':'))
      if (/(?:^|[\\/])test[-_]|(^|[\\/])(__tests__|tests?)[\\/]|\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) tests.add(file)
      results.push('  '+(depth ? '间接' : '直接')+(call ? '调用' : '引用')+' '+at+' · '+next)
      if (!caller || seen.has(caller)) continue
      seen.add(caller)
      queue.push({ record:caller, chain:next, depth:depth+1 })
    }
  }
  return {results:[...new Set(results)],tests}
}

function changedExits(prev, current) {
  const changes = []
  function unique(exits) {
    const byCondition = new Map()
    for (const e of exits) byCondition.set(e.condition,byCondition.has(e.condition) ? null : e)
    return byCondition
  }
  const old = unique(prev.exits), next = unique(current.exits)
  const retained = new Map()
  for (const [condition, a] of old) {
    if (!a) continue
    const b = next.get(condition)
    if (!next.has(condition)) changes.push([a,'原分支未找到，核对替代路径'])
    else if (b && a.value !== b.value) changes.push([a,'返回值 '+a.value+' → '+b.value+'（'+b.at+'）'])
    else if (b) {
      const opposite = retained.get(!b.value)
      const crossed = opposite?.order > b.order && opposite
      if (crossed) changes.push([a,'与 '+crossed.at+' 的先后顺序改变，核对两条件同时成立时的结果'])
      if ((retained.get(b.value)?.order ?? -1) < b.order) retained.set(b.value,b)
    }
  }
  return changes.map(([a,change]) => {
    const oldPair = prev.checks.find(c => c.value === a.value)
    const match = current.checks.find(c => c.value === a.value &&
      (!oldPair || (c.other === oldPair.other && c.args === oldPair.args)))
    const pair = match || oldPair
    const hint = pair ? '，'+(match ? '' : '基准版本')+'同参断言 ('+pair.args+') '+pair.at+' 期望 '+pair.value+
      '，'+pair.other+' 在 '+pair.otherAt+' 期望 '+pair.otherValue+
      (match ? '，需复测是否走到该分支' : '，新版未匹配到原断言组合，核对需求是否改变') : ''
    return '条件变化 '+prev.name+' 基准 '+a.at+' · '+a.condition+' · '+change+hint
  })
}

// Compare only the same bindings and rules across versions. A change can be intentional.
function evidence(before, after) {
  const results = []
  for (const [key, item] of after.imports) {
    const old = before.imports.get(key)
    if (!old?.found || item.found) continue
    const reason = item.target ? item.target+' 已无法解析该导出' : '原模块 '+old.target+' 已无法解析'
    results.push('导入失配 '+item.at+' 仍导入 '+item.name+'，'+reason)
  }
  const groups = new Map()
  for (const [key, current] of after.entries) {
    const prev = before.entries.get(key)
    if (!prev) continue
    if (prev.body !== current.body && prev.callable && current.callable) results.push(...changedExits(prev,current))
    const a = prev.rule, b = current.rule
    if (a && b && a.field === b.field && !a.literal && !b.literal) {
      const example = counterexample(a,b)
      if (example) results.push('判断变化 '+current.at+' '+current.name+' · '+b.field+' '+a.op+a.value+
        ' → '+b.op+b.value+'，'+example+'（旧 / 新）')
    }
    if (!prev.options || !current.options) continue
    const group = JSON.stringify([current.name,prev.options])
    const first = groups.get(group)
    if (!first) { groups.set(group,current); continue }
    const i = first.options.findIndex((value,i) => value !== current.options[i])
    if (i < 0 && first.options.length === current.options.length) continue
    const index = i < 0 ? first.options.length : i
    const option = r => JSON.stringify(r.options[index]) ?? '缺项'
    results.push('选项分歧 '+current.name+' 原先相同，第 '+(index+1)+' 项 '+first.at+' '+option(first)+
      ' ↔ '+current.at+' '+option(current)+'，核对是否需要同步')
  }
  return results
}

function impact(args, files) {
  const ts = compiler()
  if (!ts) throw Error('请在技能目录运行 npm install --prefix scripts --ignore-scripts')
  const skipped = new Set(), tests = new Set()
  const detailed = !!files || process.env.PRISTINE_ALL === '1'
  const summaries = [], touched = new Set()
  function graph(lines) {
    const graph = analyze(ts,lines,true)
    for (const file of graph.skipped) skipped.add(file)
    return graph
  }
  function show(record,label,prev) {
    const title = label+' '+record.at+' · '+record.name
    const {results,tests:related} = trace(record)
    for (const test of related) tests.add(test)
    const baseline = prev ? trace(prev).results.length : undefined
    const imports = prev ? prev.importSites.length+' → '+record.importSites.length : record.importSites.length
    const counts = baseline === undefined ? results.length+' 处脚本关联' :
      '脚本关联（旧 → 新）'+baseline+' → '+results.length
    const summary = title+' · '+counts+' · 具名导入 '+imports
    if (!detailed) {
      summaries.push({title:summary, size:Math.max(baseline || 0,results.length)})
      return
    }
    console.log(summary)
    for (const site of record.importSites) console.log('  具名导入 '+site)
    if (!results.length) console.log('  未解析到调用方，不能据此删除')
    for (const line of results) console.log(line)
  }
  if (files) {
    const selector = args[0] || ''
    const hash = selector.lastIndexOf('#')
    if (hash < 1 || hash === selector.length-1) throw Error('用法 --impact 文件#符号 [扫描目录...]')
    const file = path.relative(process.cwd(),path.resolve(selector.slice(0,hash)))
    const found = graph(files).records.filter(r=>r.file===file && r.name===selector.slice(hash+1))
    if (found.length !== 1) throw Error('未找到唯一定义，请核对扫描范围和符号：'+selector)
    show(found[0],'定义')
  } else {
    function index(ref) {
      const data = Object.create(null)
      for (const [file,text] of snapshot(ref).files) data[file] = text.split(/\r?\n/)
      const entries = new Map()
      const { records, imports } = graph(data)
      for (const r of records) if (r.top) entries.set(r.file+'#'+r.name,r)
      return { entries, imports }
    }
    const [from,to] = revisions(args)
    const base = index(from), tip = index(to)
    const findings = evidence(base,tip)
    for (const item of detailed ? findings : findings.slice(0,5)) console.log('复核 '+item)
    if (!detailed && findings.length > 5) console.log('共 '+findings.length+' 项变化，PRISTINE_ALL=1 展开')
    const before = base.entries, after = tip.entries
    let count = 0
    for (const key of new Set([...before.keys(),...after.keys()])) {
      const prev = before.get(key), current = after.get(key)
      if (prev?.body === current?.body) continue
      count++
      touched.add((current || prev).file)
      if (!current) show(prev,'移除（基准版本）')
      else show(current,prev ? '修改' : '新增',prev)
    }
    console.log('变动的顶层函数或变量定义：'+count+'（'+touched.size+' 个文件）')
    if (!detailed && count) {
      summaries.sort((a,b)=>b.size-a.size)
      for (const row of summaries.slice(0,5)) console.log(row.title)
      console.log('按静态引用数量排序，最多显示 5 项。PRISTINE_ALL=1 查看完整调用链。')
    }
  }
  if (tests.size) console.log('建议复测（未执行）：'+[...tests].join('、'))
  for (const f of skipped) console.log('语法错误，跳过 '+f)
  console.log('仅追踪已解析的 JS/TS 和 Vue 脚本引用，不覆盖动态分派、模板及跨服务调用。')
}

module.exports = { impact }
