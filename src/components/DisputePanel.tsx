import { useState } from 'react'
import { fields } from '../domain/records'
import type { Dispute, Item, Ruling } from '../core/types'
import { rowTime } from '../core/workspace'
import { Button, StatusPill } from '../library'

function cell(item: Item | null, key: string) {
  if (!item) return '—'
  if (key === 'name') return item.name
  if (key === 'group') return item.group
  if (key === 'note') return item.note || '—'
  return item.values[key] ?? '—'
}

const rows = [{ key: 'name', label: '记录名称' }, { key: 'group', label: '记录分组' },
  ...fields.map(field => ({ key: field.key, label: field.label })), { key: 'note', label: '备注' }]

function rulingText(ruling: Ruling) {
  const chosen = ruling.choice === 'local' ? '本机登记' : '文件登记'
  return ruling.chosen === null ? `撤销登记（按${chosen}）` : `采用${chosen}`
}

export default function DisputePanel({ disputes, rulings, canRule, onRule }: {
  disputes: Dispute[]; rulings: Ruling[]; canRule: boolean; onRule: (id: string, choice: 'local' | 'incoming') => string
}) {
  const [error, setError] = useState('')
  return <section className="panel dispute-panel" aria-label="合并争议">
    <div className="actions"><h2>合并争议</h2>
      {disputes.length > 0 && <StatusPill tone="warn">{disputes.length} 条待裁定</StatusPill>}</div>
    {disputes.length > 0 && <p>同一条登记在两台电脑上填写不一致，或一边撤销一边修改。裁定前这些登记不参与分袋试算，裁定后按选定的登记试算。</p>}
    <div className="dispute-list">
      {disputes.map(dispute => {
        const title = dispute.local?.name ?? dispute.incoming?.name ?? dispute.id
        return <article className="dispute-card" key={dispute.id}>
          <h3>{title} <small>编号 {dispute.id}</small></h3>
          <div className="table-scroll"><table>
            <thead><tr><th scope="col">字段</th><th scope="col">本机登记{dispute.local === null && '（已撤销）'}</th><th scope="col">文件登记{dispute.incoming === null && '（已撤销）'}</th></tr></thead>
            <tbody>{rows.map(row => {
              const a = cell(dispute.local, row.key)
              const b = cell(dispute.incoming, row.key)
              const changed = String(a) !== String(b)
              return <tr key={row.key}><th scope="row">{row.label}</th>
                <td className={changed ? 'changed' : ''}>{a}</td><td className={changed ? 'changed' : ''}>{b}</td></tr>
            })}</tbody>
          </table></div>
          <div className="actions action-row">
            <Button primary disabled={!canRule} onClick={() => setError(onRule(dispute.id, 'local'))}>
              {dispute.local === null ? '维持本机撤销' : '保留本机登记'}</Button>
            <Button disabled={!canRule} onClick={() => setError(onRule(dispute.id, 'incoming'))}>
              {dispute.incoming === null ? '采用文件撤销' : '采用文件登记'}</Button>
          </div>
        </article>
      })}
    </div>
    {error && <p className="feedback" role="alert">{error}</p>}
    {!canRule && disputes.length > 0 && <p>请把演示身份切换为复核员（轮值人）后裁定。</p>}
    {rulings.length > 0 && <>
      <h3>已裁定登记</h3>
      <ul className="ruling-list">{rulings.map(ruling => <li key={ruling.id}>
        编号 {ruling.id} · {rulingText(ruling)} · {rowTime(ruling.at)}</li>)}</ul>
    </>}
  </section>
}
