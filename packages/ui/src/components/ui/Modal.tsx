import { useEffect, useRef, type ReactNode } from 'react'
import { animSheetUp, animSpringIn } from '../../anim'
import { useIsMobile } from '../../hooks/useMedia'
import { useT } from '../../i18n'

/**
 * 通用弹窗。桌面（md+）：居中玻璃卡；手机（<md）：iOS 心智的底部 sheet——
 * 大圆角贴底、安全区内边距、上滑入场（20260916 智者 P2-9，全部编辑弹窗一次受益）。
 * Esc 关闭 + dialog 语义 + 焦点管理（20261027 UX 审计 U-001/U-002）。
 */
export function Modal({
  title,
  children,
  onClose,
  width = 440,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  width?: number
}) {
  const t = useT()
  const panelRef = useRef<HTMLDivElement | null>(null)
  // 惰性建 Symbol：useRef(Symbol()) 的实参每次渲染都求值（白扔一个 Symbol），
  // 且读者会误以为 token 每渲染都变（实际不变）
  const escToken = useRef<symbol | null>(null)
  if (escToken.current === null) escToken.current = Symbol('modal-esc')
  // useIsMobile 惰性初始化：首帧即拿到真实断点，避免手机首开弹窗先闪一帧桌面布局
  const isMobile = useIsMobile()

  // 入场动效：手机底部上滑，桌面弹簧缩放（reduced-motion 时两者都自动跳过）
  useEffect(() => {
    if (isMobile) animSheetUp(panelRef.current)
    else animSpringIn(panelRef.current)
  }, [isMobile])

  // 焦点管理：打开时把焦点移进弹窗（aria-modal="true" 才名副其实），
  // 关闭时还给打开它的那个元素——读屏/键盘用户不再「不知道自己在哪」
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    return () => {
      // 触发关闭的元素可能已被卸载，这时静默跳过即可
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus()
    }
  }, [])

  useEffect(() => {
    // capture：焦点在输入框里、或内层 handler 吃掉了冒泡事件时也能收到
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // 层级按 DOM 顺序判，不按挂载顺序：同为 z-50 时谁盖住谁由 DOM 顺序决定，
      // 挂载序（escStack）与绘制序可能相反（后挂载的反而在下面）
      const dialogs = document.querySelectorAll('[role="dialog"]')
      if (dialogs.length === 0) return
      const top = dialogs[dialogs.length - 1]
      if (panelRef.current && !top.contains(panelRef.current)) return
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div
      className={
        isMobile
          ? 'fixed inset-0 bg-black/25 backdrop-blur-[2px] flex items-end z-50'
          : 'fixed inset-0 bg-black/25 backdrop-blur-[2px] flex items-center justify-center z-50 p-4'
      }
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={
          isMobile
            ? 'glass-sheet rounded-t-3xl flex flex-col max-h-[88dvh] w-full pb-[max(0.75rem,env(safe-area-inset-bottom))] outline-none'
            : 'glass-sheet rounded-3xl flex flex-col max-h-[90vh] outline-none'
        }
        style={isMobile ? { maxWidth: '100vw' } : { width, maxWidth: 'calc(100vw - 2rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {isMobile && (
          <div className="flex justify-center pt-2">
            <div className="w-10 h-1 rounded-full bg-gray-300" />
          </div>
        )}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/5">
          <h2 className="text-base font-semibold text-gray-800">{title}</h2>
          <button
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-7 h-7 flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-black/5 rounded-full text-lg transition-colors"
          >
            ×
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-gray-500">{label}</span>
      {children}
    </label>
  )
}
