import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Modal, Field } from './ui/Modal'
import {
  createEvent,
  updateEvent,
  deleteEvent,
  upsertColoring,
  deleteColoring,
  upsertMark,
  searchEvents,
  getTodos,
  getSubscriptions,
  getScheduleItems,
  createScheduleItem,
  updateScheduleItem,
  deleteScheduleItem,
} from '../adapt/api'
import { Plus, Trash2 } from 'lucide-react'
import { COLORING_COLORS } from '../adapt/data'
import { subscriptionLayerFilter } from '../adapt/subscription'
import { layerLabel } from '../adapt/layerLabel'
import { useT } from '../i18n'
import type { CalEvent, Layer, ScheduleItem, Todo } from '../adapt/types'

// 充实度 5 档显示名走字典（contracts COLORING_LEVELS 的英文 key 小写映射），
// 档位顺序与 COLORING_COLORS 一一对应
const COLORING_LEVEL_KEYS = [
  'dialogs.coloringLevel.relaxed',
  'dialogs.coloringLevel.mild',
  'dialogs.coloringLevel.moderate',
  'dialogs.coloringLevel.busy',
  'dialogs.coloringLevel.productive',
] as const

// ===========================================================================
// 事件编辑器（新建 / 编辑）
// ===========================================================================

export function EventEditor({
  date,
  layers,
  event,
  onClose,
  fixedLayerId,
}: {
  date: string
  layers: Layer[]
  event?: CalEvent | null
  onClose: () => void
  fixedLayerId?: string
}) {
  const t = useT()
  const qc = useQueryClient()
  const isEdit = !!event
  // 事件图层候选（20260918 智者 R2）：订阅图层（统一判别式）与自动图层
  //（coloring/holiday/todo/todo_done，内容由系统生成，手动挂事件会被覆盖/重算
  // 冲掉）不可选；important（重要日期）是手动事件的默认落点，始终保留。
  // 此前的 sort_order<10 档位把老端自建图层（固定 sort_order=10，如早起/约饭）
  // 挡在候选外，用户无法手动挂事件——同款档位已在订阅判别式里被证伪删除。
  const { data: subs = [] } = useQuery({ queryKey: ['subscriptions'], queryFn: getSubscriptions })
  const subNames = useMemo(() => new Set(subs.map((s) => s.display_name)), [subs])
  const isSubLayer = useMemo(() => subscriptionLayerFilter(subNames), [subNames])
  const AUTO_EVENT_LAYERS = ['coloring', 'holiday', 'todo', 'todo_done']
  const builtinLayers = layers.filter(
    (l) => l.layer_id === 'important' || (!isSubLayer(l) && !AUTO_EVENT_LAYERS.includes(l.layer_id)),
  )
  // 编辑既有事件时，其所属图层若已不在候选（如历史上的 holiday 事件），保留为
  // 选项，避免一打开就悄悄改归属
  const eventLayer = event && !builtinLayers.some((l) => l.layer_id === event.layer_id)
    ? layers.find((l) => l.layer_id === event.layer_id)
    : undefined
  const layerOptions = eventLayer ? [eventLayer, ...builtinLayers] : builtinLayers

  const [title, setTitle] = useState(event?.title ?? '')
  const [edate, setEdate] = useState(event?.date ?? date)
  const [layerId, setLayerId] = useState(event?.layer_id ?? fixedLayerId ?? 'important')
  const [description, setDescription] = useState(event?.description ?? '')
  const [color, setColor] = useState(event?.color ?? '')
  // 删除失败要看得见（此前无 onError，界面关了但库里还在）
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload: CalEvent = {
        id: event?.id ?? null,
        layer_id: layerId,
        source: event?.source ?? 'manual',
        date: edate,
        title: title.trim(),
        description: description.trim() || null,
        color: color.trim() || null,
        extra: event?.extra ?? {},
        source_ref: event?.source_ref ?? null,
        sort_key: event?.sort_key ?? 0,
      }
      if (isEdit && event?.id) await updateEvent(event.id, payload)
      else await createEvent(payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['view'] })
      qc.invalidateQueries({ queryKey: ['countdown'] })
      onClose()
    },
  })

  const delMut = useMutation({
    mutationFn: () => (event?.id ? deleteEvent(event.id) : Promise.resolve({ ok: true })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['view'] })
      qc.invalidateQueries({ queryKey: ['countdown'] })
      onClose()
    },
    onError: () => setDeleteError(t('common.opFailed')),
  })

  return (
    <Modal title={isEdit ? t('dialogs.event.titleEdit') : t('dialogs.event.titleNew')} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {deleteError && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg" role="alert">
            {deleteError}
          </p>
        )}
        <Field label={t('dialogs.event.fieldTitle')}>
          <input className="tt-input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
        <div className="flex gap-2">
          <Field label={t('dialogs.event.fieldDate')}>
            <input
              type="date"
              className="tt-input"
              value={edate}
              onChange={(e) => setEdate(e.target.value)}
            />
          </Field>
          {!fixedLayerId && (
            <Field label={t('dialogs.event.fieldLayer')}>
              <select className="tt-input" value={layerId} onChange={(e) => setLayerId(e.target.value)}>
                {layerOptions.map((l) => (
                  <option key={l.layer_id} value={l.layer_id}>
                    {layerLabel(t, l.layer_id, l.display_name)}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <Field label={t('dialogs.event.fieldDesc')}>
          <textarea
            className="tt-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label={t('dialogs.event.fieldColor')}>
          <input
            className="tt-input"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            placeholder="#FF4D4D"
          />
        </Field>
        <div className="flex justify-between items-center mt-2">
          {isEdit ? (
            <button
              onClick={() => {
                if (confirm(t('dialogs.deleteEventConfirm', { title: event?.title.trim() || t('dialogs.event.fieldTitle') }))) delMut.mutate()
              }}
              className="text-sm text-red-500 hover:underline"
            >
              {t('common.delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100 rounded-lg"
            >
              {t('common.cancel')}
            </button>
            <button
              onClick={() => saveMut.mutate()}
              disabled={!title.trim() || saveMut.isPending}
              className="px-4 py-1.5 text-sm bg-pink-500 text-white rounded-lg hover:bg-pink-600 disabled:opacity-40"
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ===========================================================================
// 日程编辑器（多时段：每条含起止时间 + 标题，可增删）
// ===========================================================================

export function ScheduleEditor({
  date,
  onClose,
}: {
  date: string
  onClose: () => void
}) {
  const t = useT()
  const qc = useQueryClient()
  const { data: items = [] } = useQuery({
    queryKey: ['scheduleItems', date],
    queryFn: () => getScheduleItems(date),
  })
  const [rows, setRows] = useState<ScheduleItem[] | null>(null)
  // 删除失败要看得见（此前 .catch(() => {}) 静默吞掉，用户以为删掉了其实还在）
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const effective = rows ?? items

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['scheduleItems'] })
    qc.invalidateQueries({ queryKey: ['view'] })
  }

  const saveMut = useMutation({
    mutationFn: async () => {
      for (const r of effective) {
        if (r.id) await updateScheduleItem(r.id, r)
        else await createScheduleItem(r)
      }
    },
    onSuccess: () => {
      invalidate()
      onClose()
    },
  })

  const setRow = (i: number, patch: Partial<ScheduleItem>) => {
    setRows((prev) => {
      const base = prev ?? items
      const next = base.map((r, idx) => (idx === i ? { ...r, ...patch } : r))
      return next
    })
  }

  const addRow = () => {
    setRows((prev) => {
      const base = prev ?? items
      return [...base, { id: null, date, start_time: '09:00', end_time: '10:00', title: '', color: null, category: 'work', sort_order: base.length }]
    })
  }

  const removeRow = (i: number) => {
    // 副作用不能写在 setRows 的 updater 里：React 19 StrictMode 会调用 updater 两次，
    // deleteScheduleItem 会被发两次（开发态双删）
    const base = rows ?? items
    const target = base[i]
    setRows(base.filter((_, idx) => idx !== i))
    if (target?.id) {
      deleteScheduleItem(target.id)
        .then(() => invalidate())
        .catch(() => {
          setDeleteError(t('common.opFailed'))
          invalidate()
        })
    }
  }

  return (
    <Modal title={t('dialogs.schedule.titleWithDate', { date })} onClose={onClose} width={560}>
      <div className="flex flex-col gap-2">
        {deleteError && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg" role="alert">
            {deleteError}
          </p>
        )}
        {effective.length === 0 && (
          <p className="text-sm text-gray-400 text-center py-4">{t('dialogs.schedule.empty')}</p>
        )}
        {effective.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="flex items-center gap-2 border border-gray-200 rounded-lg px-2 py-2">
            <input
              type="time"
              className="tt-input w-[90px] text-sm"
              value={r.start_time ?? ''}
              onChange={(e) => setRow(i, { start_time: e.target.value || null })}
            />
            <span className="text-gray-400 text-xs">{t('dialogs.toTime')}</span>
            <input
              type="time"
              className="tt-input w-[90px] text-sm"
              value={r.end_time ?? ''}
              onChange={(e) => setRow(i, { end_time: e.target.value || null })}
            />
            <select
              className="tt-input w-[72px] text-sm"
              value={r.category ?? 'work'}
              onChange={(e) => setRow(i, { category: e.target.value as 'work' | 'course' | 'sport' | 'play' | 'other' })}
            >
              <option value="work">{t('dialogs.schedule.cat.work')}</option>
              <option value="course">{t('dialogs.schedule.cat.course')}</option>
              <option value="sport">{t('dialogs.schedule.cat.sport')}</option>
              <option value="play">{t('dialogs.schedule.cat.play')}</option>
              <option value="other">{t('dialogs.schedule.cat.misc')}</option>
            </select>
            <input
              className="tt-input flex-1 text-sm py-1.5"
              placeholder={t('dialogs.schedule.what')}
              value={r.title}
              onChange={(e) => setRow(i, { title: e.target.value })}
            />
            <button
              onClick={() => {
                // 已保存的行点删除即落库，必须确认；未保存的新行只是移除本地行，不必打扰
                if (!r.id || confirm(t('dialogs.deleteScheduleConfirm', { title: r.title.trim() || t('dialogs.schedule.what') }))) removeRow(i)
              }}
              className="text-gray-400 hover:text-red-500 p-1"
              title={t('dialogs.deleteScheduleItem')}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <div className="flex justify-between items-center mt-2">
          <button
            onClick={addRow}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-pink-600 hover:bg-pink-50 rounded-lg"
          >
            <Plus size={14} /> {t('dialogs.schedule.add')}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">
              {t('common.cancel')}
            </button>
            <button
              onClick={() => saveMut.mutate()}
              disabled={saveMut.isPending || effective.some((r) => !r.title.trim())}
              className="px-4 py-1.5 text-sm bg-pink-500 text-white rounded-lg hover:bg-pink-600 disabled:opacity-40"
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ===========================================================================
// 充实度选择器（5 档 + 清除）
// ===========================================================================

export function ColoringPicker({
  date,
  current,
  onClose,
}: {
  date: string
  current: number | null
  onClose: () => void
}) {
  const t = useT()
  const qc = useQueryClient()
  const setMut = useMutation({
    mutationFn: (lvl: number) => upsertColoring(date, lvl),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['view'] })
      onClose()
    },
  })
  const clearMut = useMutation({
    mutationFn: () => deleteColoring(date),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['view'] })
      onClose()
    },
  })

  return (
    <Modal title={t('dialogs.coloring.titleWithDate', { date })} onClose={onClose} width={380}>
      <p className="text-xs text-gray-500 mb-2">
        {t('dialogs.coloring.current', {
          level: current != null ? t(COLORING_LEVEL_KEYS[current]) : t('dialogs.coloring.notSet'),
        })}
      </p>
      <div className="grid grid-cols-5 gap-2">
        {COLORING_COLORS.map((c, i) => (
          <button
            key={i}
            onClick={() => setMut.mutate(i)}
            style={{ backgroundColor: c }}
            className={`h-14 rounded-lg text-xs font-medium transition hover:scale-105 ${
              i >= 3 ? 'text-white' : 'text-gray-700'
            } ${current === i ? 'ring-2 ring-pink-500' : ''}`}
          >
            {t(COLORING_LEVEL_KEYS[i])}
          </button>
        ))}
      </div>
      <div className="flex justify-between mt-4">
        <button
          onClick={() => clearMut.mutate()}
          disabled={current == null}
          className="text-sm text-gray-500 hover:underline disabled:opacity-40"
        >
          {t('dialogs.coloring.clear')}
        </button>
        <button onClick={onClose} className="px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">
          {t('common.close')}
        </button>
      </div>
    </Modal>
  )
}

// ===========================================================================
// 综合搜索：事件 + 待办（20260917 任务书 1.1-1——原来只搜事件太粗糙）
// ===========================================================================

export function SearchDialog({
  onClose,
  onJump,
  onJumpTodo,
  layers,
  excludeSub,
}: {
  onClose: () => void
  onJump: (ev: CalEvent) => void
  /** 点中待办结果：App 切到待办页并打开该待办详情 */
  onJumpTodo?: (todo: Todo) => void
  /** 图层表：与 excludeSub 配合剔除订阅来源结果 */
  layers?: Layer[]
  /** 订阅图层判别式（统一口径，见 adapt/subscription.ts）；手机端由 App 传入 */
  excludeSub?: (l: Layer) => boolean
}) {
  const t = useT()
  const [q, setQ] = useState('')
  const trimmed = q.trim()
  const { data: events, isFetching: fetchingEvents } = useQuery({
    queryKey: ['search', 'events', trimmed],
    queryFn: () => searchEvents(trimmed),
    enabled: trimmed.length > 0,
  })

  // 防抖（智者 P2-12）：待办候选是 500+500 条全量，每敲一字重拉太重
  const [debouncedQ, setDebouncedQ] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(trimmed), 250)
    return () => clearTimeout(timer)
  }, [trimmed])

  const { data: todos, isFetching: fetchingTodos } = useQuery({
    queryKey: ['search', 'todos', debouncedQ],
    queryFn: async () => {
      const [open, done] = await Promise.all([
        getTodos({ status: 'notStarted', limit: 500 }),
        getTodos({ status: 'completed', limit: 500 }),
      ])
      return [...open, ...done]
    },
    enabled: debouncedQ.length > 0,
    staleTime: 60_000,
  })

  const subLayerIds = useMemo(() => {
    if (!excludeSub || !layers) return new Set<string>()
    return new Set(layers.filter(excludeSub).map((l) => l.layer_id))
  }, [excludeSub, layers])

  const hitEvents = useMemo(() => {
    if (!events) return []
    return events.filter((ev) => !subLayerIds.has(ev.layer_id)).slice(0, 30)
  }, [events, subLayerIds])
  const hitTodos = useMemo(() => {
    if (!todos || !debouncedQ) return []
    const kw = debouncedQ.toLowerCase()
    return todos
      .filter((td) =>
        td.title.toLowerCase().includes(kw)
        || (td.body ?? '').toLowerCase().includes(kw)
        || (td.tags ?? []).some((tag) => tag.toLowerCase().includes(kw)),
      )
      .slice(0, 30)
  }, [todos, debouncedQ])


  const searching = fetchingEvents || fetchingTodos
  const nothing = trimmed.length > 0 && !searching && hitEvents.length === 0 && hitTodos.length === 0

  return (
    <Modal title={t('common.search')} onClose={onClose} width={520}>
      <input
        className="tt-input mb-3"
        placeholder={t('dialogs.search.placeholder')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
      />
      <div className="max-h-80 overflow-y-auto -mx-1">
        {nothing && <p className="text-sm text-gray-400 px-1 py-2">{t('dialogs.search.nothing', { q: trimmed })}</p>}

        {hitEvents.length > 0 && (
          <>
            <p className="text-[11px] font-semibold text-gray-400 px-1 pt-1 pb-0.5 uppercase tracking-wide">{t('dialogs.search.sectionEvents')}</p>
            {hitEvents.map((ev, i) => (
              <button
                key={`ev-${ev.id ?? i}`}
                onClick={() => onJump(ev)}
                className="w-full flex items-center gap-2 px-2 py-2 hover:bg-gray-50 rounded-md text-left"
              >
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: ev.color ?? '#9ca3af' }}
                />
                <span className="flex-1 text-sm text-gray-700 truncate">{ev.title}</span>
                <span className="text-xs text-gray-400">{ev.date.slice(5)}</span>
              </button>
            ))}
          </>
        )}

        {hitTodos.length > 0 && (
          <>
            <p className="text-[11px] font-semibold text-gray-400 px-1 pt-2 pb-0.5 uppercase tracking-wide">{t('terms.todo')}</p>
            {hitTodos.map((td) => {
              const done = td.status === 'completed'
              const overdue = !done && td.due_date != null && td.due_date < new Date().toISOString().slice(0, 10)
              return (
                <button
                  key={`todo-${td.id}`}
                  onClick={() => {
                    if (onJumpTodo) onJumpTodo(td)
                    onClose()
                  }}
                  className="w-full flex items-center gap-2 px-2 py-2 hover:bg-gray-50 rounded-md text-left"
                >
                  <span
                    className={clsx(
                      'w-3.5 h-3.5 rounded-full border flex-shrink-0 flex items-center justify-center text-[9px]',
                      done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300',
                    )}
                  >
                    {done ? '✓' : ''}
                  </span>
                  <span className={clsx('flex-1 text-sm truncate', done ? 'text-gray-400 line-through' : 'text-gray-700')}>{td.title}</span>
                  {td.due_date && (
                    <span className={clsx('text-xs flex-shrink-0', overdue ? 'text-red-500 font-medium' : 'text-gray-400')}>
                      {overdue ? t('dialogs.search.overdue') : td.due_date.slice(5)}
                    </span>
                  )}
                </button>
              )
            })}
          </>
        )}
      </div>
    </Modal>
  )
}


// ===========================================================================
// 右键上下文菜单（定位浮层，非 Modal）
// ===========================================================================

export function ContextMenu({
  x,
  y,
  date,
  onNew,
  onSchedule,
  onColoring,
  onClose,
}: {
  x: number
  y: number
  date: string
  onNew: () => void
  onSchedule: () => void
  onColoring: () => void
  onClose: () => void
}) {
  const t = useT()
  const items = [
    { label: t('dialogs.menu.newEvent'), action: onNew },
    { label: t('dialogs.editSchedule'), action: onSchedule },
    { label: t('dialogs.menu.setColoring'), action: onColoring },
  ]
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }} />
      <div
        className="fixed z-50 glass-sheet rounded-2xl py-1 min-w-[180px]"
        style={{ left: Math.min(x, window.innerWidth - 200), top: Math.min(y, window.innerHeight - 140) }}
      >
        <div className="px-3 py-1 text-[11px] text-gray-400 border-b border-black/5 mb-1">{date}</div>
        {items.map((it) => (
          <button
            key={it.label}
            onClick={it.action}
            className="w-full text-left px-3 py-1.5 text-sm text-gray-700 hover:bg-pink-50/80 hover:text-pink-600 transition-colors"
          >
            {it.label}
          </button>
        ))}
      </div>
    </>
  )
}

// ===========================================================================
// 当日新增：点点条目（选点点图层 + 时间 + 标题）
// ===========================================================================

export function DotEntryDialog({
  date,
  layers,
  excludeSub,
  onClose,
}: {
  date: string
  layers: Layer[]
  /** 订阅图层判别式（统一口径）：手机端传入，新增下拉不得出现订阅内容 */
  excludeSub?: (l: Layer) => boolean
  onClose: () => void
}) {
  const t = useT()
  const qc = useQueryClient()
  // 订阅判别统一口径（20260918 智者 R5 对齐）：桌面兜底也走 subscriptionLayerFilter，
  // 不再各写各的 jisilu_ 前缀判断
  const { data: subs = [] } = useQuery({ queryKey: ['subscriptions'], queryFn: getSubscriptions })
  const subNames = useMemo(() => new Set(subs.map((s) => s.display_name)), [subs])
  const isSubLayer = useMemo(() => subscriptionLayerFilter(subNames), [subNames])
  // 点点图层候选：自定义 dot 图层（含日程类）、其他非外部数据源的 dot 图层、
  // 以及内置 important（重要事件）。20260917 任务书 1.2-1：手机右抽屉只剩
  // 「点点/涂色」两个入口，原「事件」按钮的职责并入这里。
  // 不限 enabled（让用户能给隐藏中的图层添加内容），排除订阅图层
  // （手动加会被同步覆盖）和顶层 schedule 图层（已弃用，AM/PM/EV 结构被 schedule_items 取代）。
  const SCHEDULE_CATEGORIES = ['work', 'course', 'sport', 'play', 'other']
  const dotLayers = layers.filter((l) =>
    l.kind === 'dot'
    && !(excludeSub?.(l) ?? isSubLayer(l))
    && l.layer_id !== 'schedule',
  )
  const importantLayer = layers.find((l) => l.layer_id === 'important')
  // 日程类点点图层：config.category 属于 5 种日程分类之一
  const scheduleCatLayers = dotLayers.filter((l) => {
    const cat = (l.config as Record<string, unknown>)?.category as string | undefined
    return SCHEDULE_CATEGORIES.includes(cat ?? '')
  })
  const otherDotLayers = dotLayers.filter((l) => {
    const cat = (l.config as Record<string, unknown>)?.category as string | undefined
    return !SCHEDULE_CATEGORIES.includes(cat ?? '')
  })
  const firstOpt = scheduleCatLayers.find((l) => l.enabled) ?? otherDotLayers.find((l) => l.enabled) ?? importantLayer ?? scheduleCatLayers[0] ?? otherDotLayers[0]
  const [targetLayer, setTargetLayer] = useState<string>(firstOpt?.layer_id ?? '')
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('10:00')
  const [title, setTitle] = useState('')

  const targetCfg = layers.find((l) => l.layer_id === targetLayer)
  const targetCategory = (targetCfg?.config as Record<string, unknown>)?.category as string | undefined
  const isSchedule = SCHEDULE_CATEGORIES.includes(targetCategory ?? '')
  const isImportantEvent = targetLayer === 'important'
  const targetColor = targetCfg?.color ?? '#3D6BFB'

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!title.trim()) throw new Error(t('dialogs.dot.contentRequired'))
      if (isSchedule) {
        await createScheduleItem({
          id: null, date, start_time: startTime || null, end_time: endTime || null,
          title: title.trim(), color: targetColor, category: (targetCategory ?? 'other') as 'work' | 'course' | 'sport' | 'play' | 'other', sort_order: 0,
        })
      } else {
        await createEvent({
          id: null, layer_id: targetLayer, source: 'manual', date, title: title.trim(),
          description: null, color: targetColor, extra: {}, source_ref: null, sort_key: 0,
        })
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['view'] })
      qc.invalidateQueries({ queryKey: ['scheduleItems'] })
      onClose()
    },
  })

  return (
    <Modal title={t('dialogs.dot.titleWithDate', { date })} onClose={onClose} width={480}>
      <div className="flex flex-col gap-3">
        <Field label={t('dialogs.dot.pickLayer')}>
          <select className="tt-input" value={targetLayer} onChange={(e) => setTargetLayer(e.target.value)}>
            {scheduleCatLayers.length > 0 && (
              <optgroup label={t('dialogs.dot.groupSchedule')}>
                {scheduleCatLayers.map((l) => (
                  <option key={l.layer_id} value={l.layer_id}>
                    {layerLabel(t, l.layer_id, l.display_name)}{l.enabled ? '' : t('dialogs.hiddenSuffix')}
                  </option>
                ))}
              </optgroup>
            )}
            {importantLayer && (
              <optgroup label={t('dialogs.dot.groupEvents')}>
                <option key={importantLayer.layer_id} value={importantLayer.layer_id}>
                  {layerLabel(t, importantLayer.layer_id, importantLayer.display_name)}
                </option>
              </optgroup>
            )}
            {otherDotLayers.length > 0 && (
              <optgroup label={t('dialogs.dot.groupOther')}>
                {otherDotLayers.map((l) => (
                  <option key={l.layer_id} value={l.layer_id}>
                    {layerLabel(t, l.layer_id, l.display_name)}{l.enabled ? '' : t('dialogs.hiddenSuffix')}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>

        {!isImportantEvent && (
          <div className="flex items-center gap-2">
            <input type="time" className="tt-input w-[110px]" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            <span className="text-gray-400 text-xs">{t('dialogs.toTime')}</span>
            <input type="time" className="tt-input w-[110px]" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: targetColor }} title={t('dialogs.dot.layerColorTitle')} />
          </div>
        )}

        <Field label={t('dialogs.dot.content')}>
          <textarea
            className="tt-input min-h-[72px] resize-y"
            placeholder={t('dialogs.dot.placeholder')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">{t('common.cancel')}</button>
          <button
            onClick={() => saveMut.mutate()}
            disabled={saveMut.isPending || !title.trim()}
            className="px-4 py-1.5 text-sm bg-pink-500 text-white rounded-lg hover:bg-pink-600 disabled:opacity-40"
          >
            {t('common.add')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ===========================================================================
// 当日新增：涂色（选涂色图层 + 颜色档位）
// ===========================================================================

export function ColorEntryDialog({
  date,
  layers,
  excludeSub,
  onClose,
}: {
  date: string
  layers: Layer[]
  /** 订阅图层判别式（统一口径）：手机端传入，新增下拉不得出现订阅内容 */
  excludeSub?: (l: Layer) => boolean
  onClose: () => void
}) {
  const t = useT()
  const qc = useQueryClient()
  // 订阅判别统一口径（20260918 智者 R5 对齐）：桌面兜底也走 subscriptionLayerFilter
  const { data: subs = [] } = useQuery({ queryKey: ['subscriptions'], queryFn: getSubscriptions })
  const subNames = useMemo(() => new Set(subs.map((s) => s.display_name)), [subs])
  const isSubLayer = useMemo(() => subscriptionLayerFilter(subNames), [subNames])
  // 自动涂色图层（holiday/important/todo/todo_done）和订阅图层不允许手动新增标记
  const AUTO_LAYERS = ['holiday', 'important', 'todo', 'todo_done']
  const colorLayers = layers.filter((l) =>
    l.kind === 'color'
    && !(excludeSub?.(l) ?? isSubLayer(l))
    && !AUTO_LAYERS.includes(l.layer_id),
  )
  const firstOpt =
    colorLayers.find((l) => l.layer_id === 'coloring') ??
    colorLayers.find((l) => l.layer_id.startsWith('custom_') && l.enabled) ??
    colorLayers.find((l) => l.layer_id === 'important') ??
    colorLayers[0]
  const [targetLayer, setTargetLayer] = useState<string>(firstOpt?.layer_id ?? '')
  const [level, setLevel] = useState<number>(2)

  const targetCfg = layers.find((l) => l.layer_id === targetLayer)
  const mode = (targetCfg?.config as Record<string, unknown>)?.mode as string | undefined
  const isColoring = targetLayer === 'coloring'
  const isGraded = mode === 'graded'
  const palette = (targetCfg?.config as Record<string, unknown>)?.palette as string[] | undefined

  const saveMut = useMutation({
    mutationFn: async () => {
      if (isColoring) {
        await upsertColoring(date, level)
        return
      }
      // 自定义涂色图层走 marks 表（打卡/完成度），不进 events
      await upsertMark(targetLayer, date, isGraded ? level : null)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['view'] })
      onClose()
    },
  })

  // 按 mode 分组：打卡（solid）/ 完成度（graded + 内置 coloring）/ 关联（tag）
  const grouped: { label: string; items: typeof colorLayers }[] = [
    { label: t('dialogs.colorEntry.group.habit'), items: colorLayers.filter((l) => {
        if (l.layer_id === 'coloring') return false
        const m = (l.config as Record<string, unknown>)?.mode as string | undefined
        return m === 'solid' || !m
      }) },
    { label: t('dialogs.colorEntry.group.progress'), items: colorLayers.filter((l) => {
        if (l.layer_id === 'coloring') return true
        const m = (l.config as Record<string, unknown>)?.mode as string | undefined
        return m === 'graded'
      }) },
    { label: t('dialogs.colorEntry.group.linked'), items: colorLayers.filter((l) => {
        const m = (l.config as Record<string, unknown>)?.mode as string | undefined
        return m === 'tag'
      }) },
  ]

  return (
    <Modal title={t('dialogs.colorEntry.titleWithDate', { date })} onClose={onClose} width={440}>
      <div className="flex flex-col gap-3">
        <Field label={t('dialogs.colorEntry.pickLayer')}>
          <select className="tt-input" value={targetLayer} onChange={(e) => setTargetLayer(e.target.value)}>
            {grouped.map((g) =>
              g.items.length > 0 ? (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((l) => (
                    <option key={l.layer_id} value={l.layer_id}>
                      {layerLabel(t, l.layer_id, l.display_name)}{l.enabled ? '' : t('dialogs.hiddenSuffix')}
                    </option>
                  ))}
                </optgroup>
              ) : null,
            )}
          </select>
        </Field>

        {isColoring ? (
          <Field label={t('dialogs.colorEntry.levelFullness')}>
            <div className="grid grid-cols-5 gap-2">
              {COLORING_COLORS.map((c, i) => (
                <button
                  key={i}
                  onClick={() => setLevel(i)}
                  style={{ backgroundColor: c }}
                  className={clsx('h-12 rounded-lg text-xs font-medium', i >= 3 ? 'text-white' : 'text-gray-700', level === i && 'ring-2 ring-pink-500')}
                >
                  {t(COLORING_LEVEL_KEYS[i])}
                </button>
              ))}
            </div>
          </Field>
        ) : isGraded && palette ? (
          <Field label={t('dialogs.colorEntry.level')}>
            <div className="grid grid-cols-5 gap-2">
              {palette.map((c, i) => (
                <button
                  key={i}
                  onClick={() => setLevel(i)}
                  style={{ backgroundColor: c }}
                  className={clsx('h-12 rounded-lg', level === i && 'ring-2 ring-pink-500')}
                />
              ))}
            </div>
          </Field>
        ) : (
          <Field label={t('dialogs.colorEntry.fixedColor')}>
            <div className="flex items-center gap-2">
              <span
                className="w-8 h-8 rounded-lg flex-shrink-0"
                style={{ backgroundColor: targetCfg?.color ?? '#9ca3af' }}
              />
              <p className="text-[11px] text-gray-400">
                {t('dialogs.colorEntry.fixedColorHint')}{t('dialogs.colorEntry.fixedColorHintMore')}
              </p>
            </div>
          </Field>
        )}

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">{t('common.cancel')}</button>
          <button
            onClick={() => saveMut.mutate()}
            disabled={saveMut.isPending}
            className="px-4 py-1.5 text-sm bg-pink-500 text-white rounded-lg hover:bg-pink-600 disabled:opacity-40"
          >
            {t('dialogs.colorEntry.mark')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
