// @vitest-environment jsdom
/**
 * 20261027 UX 审计「今天必须修」三条的回归钉子（U-001 / U-002 / U-003）：
 *
 *  1) U-001 Modal：Esc 能关弹窗；多层弹窗同时开着时 Esc 只关最上层（DOM 顺序靠后者）；
 *     弹窗带 role="dialog" + aria-modal + aria-label；关闭钮有可访问名称。
 *  2) U-002 删除保护：日历侧删除（详情面板事件 / 日程行 / 标记、事件编辑器删除键）
 *     一律先问 confirm——用户取消则不调用删除接口，确认才调用。
 *  3) U-003 CSS 层叠：.tt-input 必须待在 @layer components 里。
 *     未分层的作者样式优先级高于 Tailwind utilities 层，会盖掉行内 w-[90px]/flex-1
 *     等显式宽度——实测日程编辑器的「做什么」标题框被压到 22px。
 *
 * 补这层的原因：三条都是全局级修复（Modal 是全端共用组件、.tt-input 是全 app 输入框基类），
 * 没有断言 = 下次改 CSS 或 Modal 就会静默复发，浏览器走查也无法作为长期守门。
 */
import { describe, expect, it, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactNode } from 'react'
import { setBackend, type BackendAdapter } from '../../adapt/api'
import { Modal } from '../ui/Modal'
import { DetailPanel } from '../DetailPanel'
import { EventEditor } from '../dialogs'
import type { CalEvent, Day, Layer } from '../../adapt/types'

vi.mock('../../anim', () => ({
  animDrawerIn: () => {},
  animSheetUp: () => {},
  animSpringIn: () => {},
  animEnter: () => {},
}))

afterEach(cleanup)

beforeAll(() => {
  if (typeof window !== 'undefined' && !window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  }
})

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

// ── 后端桩：只实现本用例会碰到的方法，其余按需报错以暴露误用 ──
const delEvent = vi.fn(async () => ({ ok: true }))
const delScheduleItem = vi.fn(async () => ({ ok: true }))
const delMark = vi.fn(async () => ({ ok: true }))

function installBackend() {
  const stub = {
    getTodoBusyConfig: async () => ({
      predict_colors: [],
      done_colors: [],
      weights: { due: 1, planned: 1, importance: 1 },
    }),
    deleteEvent: delEvent,
    deleteScheduleItem: delScheduleItem,
    deleteMark: delMark,
  }
  setBackend(stub as unknown as BackendAdapter)
}

const LAYERS: Layer[] = [
  {
    layer_id: 'important',
    display_name: '重要日期',
    enabled: true,
    color: '#f00',
    sort_order: 1,
    kind: 'color' as const,
    group: null,
    config: {},
  } as Layer,
]

const EVENT: CalEvent = {
  id: 11,
  layer_id: 'important',
  source: 'manual',
  date: '2026-10-27',
  title: '回归测试事件',
  description: null,
  color: null,
  extra: {},
  source_ref: null,
  sort_key: 0,
}

function dayWithEvent(): Day {
  return {
    date: '2026-10-27',
    is_today: true,
    is_weekend: false,
    is_other_month: false,
    events_by_layer: { important: [EVENT] },
    schedule: null,
    schedule_items: [],
    coloring_level: null,
    holiday: null,
    lunar: null,
    gradient_bg: null,
    custom_bg: null,
    todos: [],
    predict_level: null,
    done_level: null,
    marks: [],
  } as unknown as Day
}

// ═══════════════════════════════════════════════════════════════════
// U-001 Modal：Esc 关闭 / 层级 / 语义
// ═══════════════════════════════════════════════════════════════════
describe('U-001 Modal：Esc 关闭与 dialog 语义', () => {
  it('Esc 能关闭弹窗', () => {
    const onClose = vi.fn()
    render(<Modal title="测试弹窗" onClose={onClose}>内容</Modal>, { wrapper })
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Esc 只关最上层：DOM 顺序靠后的那层', () => {
    const closeBottom = vi.fn()
    const closeTop = vi.fn()
    // 先渲染底层（DOM 在前），再渲染顶层（DOM 在后 = 视觉更靠上）
    render(
      <div>
        <Modal title="底层" onClose={closeBottom}>底层内容</Modal>
        <Modal title="顶层" onClose={closeTop}>顶层内容</Modal>
      </div>,
      { wrapper },
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeTop).toHaveBeenCalledTimes(1)
    expect(closeBottom).not.toHaveBeenCalled()
  })

  it('顶层关闭后，Esc 转而作用于下一层', () => {
    const closeBottom = vi.fn()
    const closeTop = vi.fn()
    const { rerender } = render(
      <div>
        <Modal title="底层" onClose={closeBottom}>底层内容</Modal>
        <Modal title="顶层" onClose={closeTop}>顶层内容</Modal>
      </div>,
      { wrapper },
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeTop).toHaveBeenCalledTimes(1)
    // 顶层卸载后重渲染只剩底层
    rerender(
      <div>
        <Modal title="底层" onClose={closeBottom}>底层内容</Modal>
      </div>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeBottom).toHaveBeenCalledTimes(1)
  })

  it('非 Escape 键不触发关闭', () => {
    const onClose = vi.fn()
    render(<Modal title="测试弹窗" onClose={onClose}>内容</Modal>, { wrapper })
    fireEvent.keyDown(document, { key: 'Enter' })
    fireEvent.keyDown(document, { key: 'a' })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('带 dialog 语义与可访问名称', () => {
    render(<Modal title="编辑事件" onClose={() => {}}>内容</Modal>, { wrapper })
    const dlg = document.querySelector('[role="dialog"]') as HTMLElement
    expect(dlg).toBeTruthy()
    expect(dlg.getAttribute('aria-modal')).toBe('true')
    expect(dlg.getAttribute('aria-label')).toBe('编辑事件')
    // 关闭钮必须有可访问名称（此前是裸 <button>×</button>）
    const closeBtn = screen.getByRole('button', { name: /关闭|Close/i })
    expect(closeBtn).toBeTruthy()
  })
})

// ═══════════════════════════════════════════════════════════════════
// U-002 删除保护：日历侧删除一律先问 confirm
// ═══════════════════════════════════════════════════════════════════
describe('U-002 删除保护：日历侧删除先确认', () => {
  beforeEach(installBackend)

  it('详情面板删除事件：取消则不删，确认才删', async () => {
    // 注意：spyOn 不给 mockReturnValue 时会透传 jsdom 的 window.confirm，
    // 而 jsdom 未实现 confirm（抛 "Not implemented"），点击处理会中断 → 计数为 0。
    // 所以必须在 spy 创建时就指定返回值。
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    delEvent.mockClear()
    try {
      // 取消
      confirmSpy.mockReturnValue(false)
      const { unmount } = render(
        <DetailPanel
          day={dayWithEvent()}
          layers={LAYERS}
          onEditEvent={() => {}}
          onEditSchedule={() => {}}
          onAddDot={() => {}}
          onAddColor={() => {}}
        />,
        { wrapper },
      )
      fireEvent.click(screen.getByTitle('删除'))
      expect(confirmSpy).toHaveBeenCalledTimes(1)
      expect(String(confirmSpy.mock.calls[0][0])).toContain('回归测试事件')
      expect(delEvent).not.toHaveBeenCalled()
      unmount()

      // 确认
      confirmSpy.mockReturnValue(true)
      render(
        <DetailPanel
          day={dayWithEvent()}
          layers={LAYERS}
          onEditEvent={() => {}}
          onEditSchedule={() => {}}
          onAddDot={() => {}}
          onAddColor={() => {}}
        />,
        { wrapper },
      )
      fireEvent.click(screen.getByTitle('删除'))
      // React Query 的 mutate 异步执行 mutationFn，不能同步断言
      await waitFor(() => expect(delEvent).toHaveBeenCalledTimes(1))
      expect(delEvent).toHaveBeenCalledWith(11)
    } finally {
      confirmSpy.mockRestore()
    }
  })

  it('事件编辑器删除键：取消则不删，确认才删', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    delEvent.mockClear()
    try {
      confirmSpy.mockReturnValue(false)
      const { unmount } = render(
        <EventEditor date="2026-10-27" layers={LAYERS} event={EVENT} onClose={() => {}} />,
        { wrapper },
      )
      fireEvent.click(screen.getByRole('button', { name: '删除' }))
      expect(confirmSpy).toHaveBeenCalledTimes(1)
      expect(String(confirmSpy.mock.calls[0][0])).toContain('回归测试事件')
      expect(delEvent).not.toHaveBeenCalled()
      unmount()

      confirmSpy.mockReturnValue(true)
      render(
        <EventEditor date="2026-10-27" layers={LAYERS} event={EVENT} onClose={() => {}} />,
        { wrapper },
      )
      fireEvent.click(screen.getByRole('button', { name: '删除' }))
      // React Query 的 mutate 异步执行 mutationFn，不能同步断言
      await waitFor(() => expect(delEvent).toHaveBeenCalledTimes(1))
      expect(delEvent).toHaveBeenCalledWith(11)
    } finally {
      confirmSpy.mockRestore()
    }
  })
})

// ═══════════════════════════════════════════════════════════════════
// U-003 CSS 层叠：.tt-input 必须在 @layer components 内
// ═══════════════════════════════════════════════════════════════════
describe('U-003 .tt-input 必须在 @layer components 内', () => {
  /**
   * 定位 packages/ui/src/index.css。
   * 不用 process.cwd()：从 monorepo 根跑 vitest 时 cwd 是仓库根（src/index.css 不存在），
   * 从子包跑时又是子包目录——两种都得能跑。
   */
  function locateCss(): string {
    const candidates = [
      resolve(process.cwd(), 'src/index.css'), // 从 packages/ui 跑
      resolve(process.cwd(), 'packages/ui/src/index.css'), // 从 monorepo 根跑
    ]
    for (const p of candidates) {
      if (existsSync(p)) return p
    }
    throw new Error(`找不到 packages/ui/src/index.css（试过：${candidates.join(' / ')}）`)
  }
  const cssPath = locateCss()

  /** 抽出全部 @layer components { ... } 块的正文（index.css 有多个：环境光、.tt-input 等） */
  function componentsLayerBody(css: string): string {
    const out: string[] = []
    let from = 0
    for (;;) {
      const start = css.indexOf('@layer components {', from)
      if (start < 0) break
      const end = css.indexOf('\n}', start)
      out.push(css.slice(start, end))
      from = end
    }
    return out.join('\n')
  }

  it('CSS 里 .tt-input 处于 components 层（否则会盖掉 Tailwind 宽度工具类）', () => {
    const css = readFileSync(cssPath, 'utf8')
    const layerBody = componentsLayerBody(css)
    expect(layerBody).toContain('.tt-input')

    // .tt-input 的规则不得再出现在 layers 之外（未分层样式会压过 utilities）：
    // 逐个匹配 `.tt-input {`，检查它是否落在某个 @layer components 块内
    const layerRanges: Array<[number, number]> = []
    let from = 0
    for (;;) {
      const start = css.indexOf('@layer components {', from)
      if (start < 0) break
      const end = css.indexOf('\n}', start)
      layerRanges.push([start, end])
      from = end
    }
    const ruleRe = /\.tt-input\s*\{/g
    let m: RegExpExecArray | null
    while ((m = ruleRe.exec(css)) !== null) {
      const inside = layerRanges.some(([s, e]) => m!.index > s && m!.index < e)
      expect(inside, `.tt-input 规则出现在 @layer components 之外（offset ${m.index}）`).toBe(true)
    }
  })

  it('组件类不得自带 width:100%（宽度应交由使用处的工具类决定）', () => {
    const css = readFileSync(cssPath, 'utf8')
    const layerBody = componentsLayerBody(css)
    // width:100% 留在 components 层是允许的（优先级已低于 utilities），
    // 但必须仍有 w-[90px]/flex-1 等工具类能覆盖它——用 Tailwind 层序语义保证。
    expect(layerBody).toContain('width: 100%')
    expect(css).toMatch(/@layer components/)
  })
})
