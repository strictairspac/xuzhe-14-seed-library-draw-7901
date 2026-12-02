import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { activeItems, buildExchange, initSync, mergeExchange, parseExchange, ruleDispute } from './exchange'
import type { MergeReport } from './exchange'
import { downloadJson } from './exports'
import { meta } from './workspace'
import { readState, writeState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Item, Parameters, Role, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', sync: initSync(structuredClone(seedRecords)) }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    exportRegister() {
      const file = buildExchange(current.items, current.sync, meta.title)
      const stamp = file.exportedAt.slice(0, 16).replace(/[-:T]/g, '')
      downloadJson(meta.slug + '-register-' + stamp + '.json', file)
      return ''
    },
    importRegister(text: string): { error: string; report?: MergeReport } {
      if (current.role !== 'operator') return { error: '请切换到录入员后导入登记文件。' }
      const file = parseExchange(text)
      if (typeof file === 'string') return { error: file }
      for (const entry of file.entries) {
        if (!entry.item) continue
        const invalid = validateFields(fields, entry.item.values)
        if (invalid) return { error: `登记「${entry.item.name || entry.id}」未通过校验：${invalid}` }
      }
      const merged = mergeExchange(current.items, current.sync, file)
      const error = commit({ ...current, items: merged.items, sync: merged.sync })
      return error ? { error } : { error: '', report: merged.report }
    },
    rule(id: string, choice: 'local' | 'incoming') {
      if (current.role !== 'reviewer') return '请切换到复核员（轮值人）后裁定争议。'
      if (!current.sync.disputes.some(dispute => dispute.id === id)) return '这条争议已经不存在。'
      const ruled = ruleDispute(current.items, current.sync, id, choice)
      return commit({ ...current, items: ruled.items, sync: ruled.sync })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const available = activeItems(current.items, current.sync)
      const items = available.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = createSnapshot(items, parameters, scenario)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
