import type { Item, Ruling, SyncState } from './types'

export const EXCHANGE_KIND = 'zsqian-register-exchange'
export const EXCHANGE_VERSION = 1

export type ExchangeEntry = { id: string; digest: string; item: Item | null }
export type ExchangeFile = { kind: string; version: number; workspace: string; exportedAt: string; entries: ExchangeEntry[] }
export type MergeReport = { added: number; updated: number; removed: number; disputed: number; skipped: number; held: number; pending: number }

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  return '{' + entries.map(([key, entry]) => JSON.stringify(key) + ':' + canonical(entry)).join(',') + '}'
}

// 内容指纹：空登记（已撤销）固定为空串，其余取规范化 JSON 的 FNV-1a 散列。
export function digestItem(item: Item | null): string {
  if (item === null) return ''
  const text = canonical(item)
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function initSync(items: Item[]): SyncState {
  return { base: Object.fromEntries(items.map(item => [item.id, digestItem(item)])), disputes: [], rulings: [] }
}

// 未决争议的登记在裁定前不参与分袋试算。
export function activeItems(items: Item[], sync: SyncState): Item[] {
  if (!sync.disputes.length) return items
  const blocked = new Set(sync.disputes.map(dispute => dispute.id))
  return items.filter(item => !blocked.has(item.id))
}

export function buildExchange(items: Item[], sync: SyncState, workspace: string): ExchangeFile {
  const entries: ExchangeEntry[] = items.map(item => ({ id: item.id, digest: digestItem(item), item }))
  for (const [id, digest] of Object.entries(sync.base)) {
    if (digest && !items.some(item => item.id === id)) entries.push({ id, digest: '', item: null })
  }
  return { kind: EXCHANGE_KIND, version: EXCHANGE_VERSION, workspace, exportedAt: new Date().toISOString(), entries }
}

function validItem(item: unknown): item is Item {
  if (!item || typeof item !== 'object') return false
  const record = item as Item
  return typeof record.id === 'string' && typeof record.name === 'string' && typeof record.group === 'string'
    && typeof record.note === 'string' && !!record.values && typeof record.values === 'object' && !Array.isArray(record.values)
}

export function parseExchange(text: string): ExchangeFile | string {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return '文件不是有效的 JSON，请选择本系统导出的登记文件。'
  }
  if (!data || typeof data !== 'object') return '登记文件格式不正确。'
  const file = data as ExchangeFile
  if (file.kind !== EXCHANGE_KIND) return '这不是登记交换文件，请核对后重新导出。'
  if (file.version !== EXCHANGE_VERSION) return '登记文件版本不兼容，请两台电脑用同一版本导出。'
  if (!Array.isArray(file.entries)) return '登记文件缺少登记条目。'
  for (const entry of file.entries) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.digest !== 'string') return '登记文件条目损坏。'
    if (entry.item !== null && !validItem(entry.item)) return '登记文件条目内容不完整。'
    if (entry.digest !== digestItem(entry.item)) return '登记文件校验失败，内容可能被改动过。'
  }
  return file
}

// 三方合并：以 base 指纹为共同底稿，逐条比对本机与文件。
// 已裁定的登记永远按裁定办；双方一致或对方未动则跳过（重试不重复）；
// 仅对方动过的当场采用；双方都动过且不一致则挂起为争议。
export function mergeExchange(items: Item[], sync: SyncState, file: ExchangeFile) {
  const nextItems = [...items]
  const base = { ...sync.base }
  const disputes = [...sync.disputes]
  const rulings = [...sync.rulings]
  const report: MergeReport = { added: 0, updated: 0, removed: 0, disputed: 0, skipped: 0, held: 0, pending: 0 }
  for (const entry of file.entries) {
    if (rulings.some(ruling => ruling.id === entry.id)) {
      report.held += 1
      continue
    }
    if (disputes.some(dispute => dispute.id === entry.id)) {
      report.pending += 1
      continue
    }
    const index = nextItems.findIndex(item => item.id === entry.id)
    const local = index >= 0 ? nextItems[index] : null
    const localDigest = digestItem(local)
    const baseDigest = base[entry.id] ?? ''
    if (entry.digest === localDigest || entry.digest === baseDigest) {
      report.skipped += 1
      continue
    }
    if (localDigest === baseDigest) {
      if (entry.item === null) {
        if (index >= 0) nextItems.splice(index, 1)
        report.removed += 1
      } else if (index >= 0) {
        nextItems[index] = entry.item
        report.updated += 1
      } else {
        nextItems.push(entry.item)
        report.added += 1
      }
      base[entry.id] = entry.digest
      continue
    }
    disputes.push({ id: entry.id, at: new Date().toISOString(), local, incoming: entry.item })
    report.disputed += 1
  }
  return { items: nextItems, sync: { base, disputes, rulings }, report }
}

// 轮值人裁定：选定一边的登记（或撤销），记录裁定结果。
// 裁定写入 rulings 后，旧文件再次导入也不会推翻裁定。
export function ruleDispute(items: Item[], sync: SyncState, id: string, choice: 'local' | 'incoming') {
  const dispute = sync.disputes.find(entry => entry.id === id)
  if (!dispute) return { items, sync }
  const chosen = choice === 'local' ? dispute.local : dispute.incoming
  const nextItems = chosen === null
    ? items.filter(item => item.id !== id)
    : items.some(item => item.id === id) ? items.map(item => item.id === id ? chosen : item) : [...items, chosen]
  const ruling: Ruling = { id, at: new Date().toISOString(), choice, chosen }
  const syncNext: SyncState = {
    base: { ...sync.base, [id]: digestItem(chosen) },
    disputes: sync.disputes.filter(entry => entry.id !== id),
    rulings: [ruling, ...sync.rulings],
  }
  return { items: nextItems, sync: syncNext }
}

export function reportText(report: MergeReport): string {
  const parts: string[] = []
  if (report.added) parts.push(`新增 ${report.added} 条`)
  if (report.updated) parts.push(`更正 ${report.updated} 条`)
  if (report.removed) parts.push(`撤销 ${report.removed} 条`)
  if (report.disputed) parts.push(`争议 ${report.disputed} 条待轮值人裁定`)
  if (report.held) parts.push(`${report.held} 条按既往裁定保留`)
  if (report.pending) parts.push(`${report.pending} 条已有争议在等裁定`)
  if (report.skipped) parts.push(`${report.skipped} 条一致跳过`)
  return parts.length ? '已合并：' + parts.join('，') + '。' : '文件里没有需要合并的登记。'
}
