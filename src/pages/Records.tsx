import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { meta } from '../core/workspace'
import { groupNames, matchingRecords } from '../core/records'
import { emptyRecord } from '../core/validation'
import { reportText } from '../core/exchange'
import type { MergeReport } from '../core/exchange'
import type { Item } from '../core/types'
import { fields } from '../domain/records'
import { Button } from '../library'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead'
import RecordTable from '../components/RecordTable'
import RecordEditor from '../components/RecordEditor'
import DisputePanel from '../components/DisputePanel'

export default function Records() {
  const { items, role, sync } = useWorkspace()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [edited, setEdited] = useState<Item>()
  const [report, setReport] = useState<MergeReport>()
  const [mergeError, setMergeError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const editable = role === 'operator'
  const visible = matchingRecords(items, query, group)
  const disputed = new Set(sync.disputes.map(dispute => dispute.id))

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const result = workspace.importRegister(await file.text())
    setMergeError(result.error)
    setReport(result.report)
  }

  return <main>
    <SectionHead title={meta.modules[1]} hint="筛选本批资料。演算可直接引用这里的记录。两台电脑离线登记时，可导出登记文件收摊后合并。">
      <div className="actions">
        <Button onClick={() => { setMergeError(''); setReport(undefined); workspace.exportRegister() }}>导出登记文件</Button>
        {editable && <Button onClick={() => picker.current?.click()}>导入登记文件</Button>}
        {editable && <Button primary onClick={() => setEdited(emptyRecord(fields))}>新增记录</Button>}
      </div>
    </SectionHead>
    <input ref={picker} type="file" accept="application/json,.json" hidden onChange={onPick} aria-label="选择登记文件" />
    {mergeError && <p className="feedback" role="alert">{mergeError}</p>}
    {report && !mergeError && <p className={'merge-report' + (report.disputed ? ' warn' : '')} role="status">
      {reportText(report)}{report.disputed > 0 && '争议登记在裁定前不参与分袋试算。'}</p>}
    {(sync.disputes.length > 0 || sync.rulings.length > 0) &&
      <DisputePanel disputes={sync.disputes} rulings={sync.rulings} canRule={role === 'reviewer'} onRule={workspace.rule} />}
    <section className="panel">
      <div className="filters">
        <label className="field"><span>搜索记录</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="名称、分组、备注或字段值" /></label>
        <label className="field"><span>分组</span><select value={group} onChange={event => setGroup(event.target.value)}><option value="">全部分组</option>
          {groupNames(items).map(name => <option key={name}>{name}</option>)}</select></label>
        <small>{visible.length} / {items.length} 条</small>
      </div>
      <RecordTable items={visible} fields={fields} editable={editable} disputed={disputed} onEdit={setEdited} />
    </section>
    {edited && editable && <RecordEditor source={edited} onSave={workspace.save} onRemove={workspace.remove} onClose={() => setEdited(undefined)} />}
  </main>
}
