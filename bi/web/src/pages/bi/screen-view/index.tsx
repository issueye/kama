/**
 * 大屏投放与预览页（F18 核心交付 / Delphi 事件驱动运行时）。
 * - 纯净全屏无布局（DOC-03 §3.1）
 * - 支持四种自适应模式（scale/stretch/width/height）
 * - 组件按 z 轴绝对定位，只读渲染
 * - 挂载 useScreenPolling 自动触发数据批量查询与轮询
 * - 接入 Delphi 运行时事件系统：支持非可视组件后台运行、动态显隐与 Toast 提示
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { getScreen, getPublishScreenView, getScreenView } from '@/api/screen';
import { Button, Spinner } from 'chestnut';
import { Icon } from 'chestnut';
import { useScreenPolling } from '@/hooks/useWidgetData';
import { useRuntimeStore, useWidgetVisibility, dispatchWidgetEvent } from '@/hooks/useWidgetEvents';
import { queryCache, setPublishChannel } from '@/utils/request-cache';
import { ERR } from '@/types/common';
import type { FitMode, ScreenDetail, ScreenViewData } from '@/types/screen';
import type { Widget } from '@/types/widget';
import { getWidgetDef } from '@/widgets/registry';
import { WidgetRenderer } from '@/widgets/render/WidgetRenderer';
import { AnnouncementBar } from './AnnouncementBar';

export interface ScreenViewProps {
  /** preview：设计器预览，带顶部常驻控制栏；view：投放地址，纯净展示（控制条鼠标划入临时出现） */
  mode: 'preview' | 'view';
  /**
   * 免登录投放令牌（DOC-04 §3.19）：非空时本页全部请求改走 `/api/publish/screens/*` 免鉴权端点，
   * 且任何错误都不跳登录；为空时保持「登录 + bi:screen:view」的既有链路。
   */
  publishToken?: string;
}

/** 预览模式顶栏的兜底高度：真实高度挂载后运行时测量（offsetHeight 含边框） */
const TOOLBAR_FALLBACK_HEIGHT = 56;

export default function ScreenViewPage({ mode, publishToken }: ScreenViewProps) {
  const { t } = useTranslation('bi');
  const { id } = useParams<{ id: string }>();
  const screenIdentifier = id?.trim() || '';
  const navigate = useNavigate();
  /** 是否走免登录投放通道（§3.19）：仅 token 非空时成立 */
  const isPublishMode = mode === 'view' && Boolean(publishToken);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [data, setData] = useState<ScreenDetail | ScreenViewData | null>(null);
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [toolbarVisible, setToolbarVisible] = useState(mode === 'preview');
  // 预览模式顶栏常驻：画布可用高度要扣除它，否则按全视口居中的画布顶部会被遮住
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(TOOLBAR_FALLBACK_HEIGHT);

  // 0. 投放通道注册（§3.19）：必须在首次取数之前设置，故声明在 loadData 的副作用之前；
  //    卸载（或 token 变化）时清空，避免把设计器 / 预览的取数带偏。
  useEffect(() => {
    if (!publishToken) return;
    setPublishChannel({ code: screenIdentifier, token: publishToken });
    return () => setPublishChannel(null);
  }, [publishToken, screenIdentifier]);

  // 1. 加载大屏数据
  const loadData = useCallback(async () => {
    if (!screenIdentifier) {
      setError(t('screenView.error.invalidId'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      if (mode === 'preview') {
        const detail = await getScreen(screenIdentifier);
        setData(detail);
      } else if (publishToken) {
        // 免登录投放通道：错误全部由本页错误卡呈现（silent 避免匿名观众被 toast 打扰）
        const viewData = await getPublishScreenView(screenIdentifier, publishToken, { silent: true });
        setData(viewData);
      } else {
        const viewData = await getScreenView(screenIdentifier);
        setData(viewData);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorCode(err.code);
        setError(err.message || t('screenView.error.loadFailed'));
      } else {
        setError(t('screenView.error.loadFailedDetail'));
      }
    } finally {
      setLoading(false);
    }
  }, [screenIdentifier, mode, publishToken, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // 2. 视口大小监听
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  // 2.1 运行时测量顶栏实际高度（字号折行、按钮换行都会影响它），随尺寸变化重测
  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    const update = () => setToolbarHeight(el.offsetHeight || TOOLBAR_FALLBACK_HEIGHT);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [toolbarVisible]);

  // 3. 挂载数据轮询
  const widgets = useMemo(() => data?.widgets ?? [], [data?.widgets]);
  useScreenPolling(widgets, data?.refreshInterval ?? 0);

  // 4. 手动刷新数据
  const handleRefresh = useCallback(() => {
    queryCache.clear();
    loadData();
  }, [loadData]);

  // 5. 全屏切换
  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // 忽略全屏被浏览器权限拦截的情况
    }
  }, []);

  // 6. 视口自适应缩放计算（DOC-03 §6.1 / §9 F18）
  const canvasStyle = useMemo(() => {
    if (!data) return {};
    const W = data.width || 1920;
    const H = data.height || 1080;
    // 预览模式顶栏常驻：垂直方向以顶栏下缘为画布起点，避免遮挡顶部内容；
    // 投放视图的控制条是鼠标划入才出现的临时悬浮层，保持全视口居中不预留。
    const reserve = mode === 'preview' ? toolbarHeight : 0;
    const vw = viewport.w;
    const vh = Math.max(0, viewport.h - reserve);
    const fitMode: FitMode = data.fitMode || 'scale';

    let scaleX = 1;
    let scaleY = 1;
    let left = 0;
    let top = reserve;

    switch (fitMode) {
      case 'stretch':
        scaleX = vw / W;
        scaleY = vh / H;
        break;
      case 'width': {
        const s = vw / W;
        scaleX = s;
        scaleY = s;
        top = reserve + Math.max(0, (vh - H * s) / 2);
        break;
      }
      case 'height': {
        const s = vh / H;
        scaleX = s;
        scaleY = s;
        left = Math.max(0, (vw - W * s) / 2);
        break;
      }
      case 'scale':
      default: {
        const s = Math.min(vw / W, vh / H);
        scaleX = s;
        scaleY = s;
        left = Math.max(0, (vw - W * s) / 2);
        top = reserve + Math.max(0, (vh - H * s) / 2);
        break;
      }
    }

    return {
      width: W,
      height: H,
      transform: `scale(${scaleX}, ${scaleY})`,
      transformOrigin: '0 0',
      left,
      top,
      position: 'absolute' as const,
      backgroundColor: data.bgColor || '#0b1a33',
      backgroundImage: data.bgImage ? `url(${data.bgImage})` : undefined,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }, [data, viewport, mode, toolbarHeight]);

  // 7. 加载中与错误态
  if (loading) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-[color:rgb(var(--screen-bg-from,11_18_32))] text-[color:rgb(var(--screen-text-sub,143_163_191))]">
        <Spinner size={32} className="text-[color:rgb(var(--screen-palette-1,77_208_225))]" />
        <div className="text-sm font-medium tracking-wide">{t('screenView.loading')}</div>
      </div>
    );
  }

  if (error || !data) {
    // 投放通道两种专属错误态：令牌无效/已下线（B0541）与未发布（B0521）；两者都不跳登录
    const isInvalidLink = errorCode === ERR.PUBLISH_TOKEN_INVALID;
    const isUnpublished = errorCode === ERR.SCREEN_NOT_PUBLISHED;
    const hasDedicatedNotice = isInvalidLink || isUnpublished;
    const noticeTitle = isInvalidLink
      ? t('screenView.error.linkInvalidTitle')
      : t('screenView.error.unpublishedTitle');
    const noticeDesc = isInvalidLink
      ? t('screenView.error.linkInvalidDesc')
      : t('screenView.error.unpublishedDesc');
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[color:rgb(var(--screen-bg-from,11_18_32))] p-6">
        <div className="w-full max-w-md rounded-sm border border-[color:rgb(var(--screen-line,38_58_86))] bg-[color:var(--screen-panel,rgb(17_30_52_/_0.72))] p-8 text-center">
          <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full border border-[color:rgb(var(--screen-palette-5,243_104_160)_/_0.2)] bg-[color:rgb(var(--screen-palette-5,243_104_160)_/_0.1)] text-[color:rgb(var(--screen-palette-5,243_104_160))]">
            <Icon name={hasDedicatedNotice ? 'shield' : 'close'} />
          </div>
          <h2 className="mb-2 text-xl font-semibold text-[color:rgb(var(--screen-text,230_237_247))]">
            {hasDedicatedNotice ? noticeTitle : t('screenView.error.title')}
          </h2>
          <p className="mb-6 text-sm text-[color:rgb(var(--screen-text-sub,143_163_191))]">
            {hasDedicatedNotice ? noticeDesc : error}
          </p>
          <div className="flex justify-center gap-3">
            {mode === 'preview' ? (
              <Button variant="primary" onClick={() => navigate(`/bi/screen/${data?.id || screenIdentifier}/design`)}>
                {t('screenView.backToDesigner')}
              </Button>
            ) : (
              <Button variant="primary" onClick={handleRefresh}>
                {t('screenView.retry')}
              </Button>
            )}
            {/* 免登录观众既无账号也无权限，管理端列表入口一律不呈现（避免撞 /login） */}
            {isPublishMode ? null : (
              <Button variant="default" onClick={() => navigate('/bi/screen')}>
                {t('screenView.backToList')}
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 select-none overflow-hidden bg-[color:rgb(var(--screen-bg-from,11_18_32))]"
      onMouseEnter={() => setToolbarVisible(true)}
      onMouseLeave={() => mode === 'view' && setToolbarVisible(false)}
    >
      {/* 运行时全局 Toast 通知 */}
      <GlobalToastList />

      {/* 平台公告滚动条：仅投放视图，发布 / 停用经轮询自动生效；投放通道走免登录端点（§3.19 #101） */}
      {mode === 'view' && typeof data.id === 'number' ? (
        <AnnouncementBar screenId={data.id} publishCode={screenIdentifier} publishToken={publishToken} />
      ) : null}

      {/* 悬浮顶栏 / 控制栏 */}
      <div
        ref={toolbarRef}
        className={`fixed top-0 left-0 right-0 z-50 flex items-center justify-between border-b border-[color:rgb(var(--screen-line,38_58_86))] bg-[color:var(--screen-panel,rgb(17_30_52_/_0.72))] px-6 py-3 text-[color:rgb(var(--screen-text,230_237_247))] transition-all duration-300 ${
          toolbarVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-full pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3">
          {mode === 'preview' && (
            <button
              type="button"
              onClick={() => navigate(`/bi/screen/${data?.id || screenIdentifier}/design`)}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[color:rgb(var(--screen-line,38_58_86))] bg-[color:rgb(var(--screen-bg-from,11_18_32)_/_0.6)] px-3 py-1.5 text-xs font-medium text-[color:rgb(var(--screen-text,230_237_247))] transition-colors hover:border-[color:rgb(var(--screen-palette-1,77_208_225))]"
              title={t('screenView.backToDesigner')}
            >
              <Icon name="arrow-left" className="text-sm" />
              {t('screenView.backToDesigner')}
            </button>
          )}
          <div className="max-w-md truncate text-sm font-semibold text-[color:rgb(var(--screen-text,230_237_247))]">{data.name}</div>
          <span className="rounded-full border border-[color:rgb(var(--screen-palette-1,77_208_225)_/_0.3)] bg-[color:rgb(var(--screen-palette-1,77_208_225)_/_0.2)] px-2 py-0.5 font-mono text-10 uppercase text-[color:rgb(var(--screen-palette-1,77_208_225))]">
            {data.width} × {data.height}
          </span>
          <span className="rounded-full border border-[color:rgb(var(--screen-line,38_58_86))] bg-[color:rgb(var(--screen-bg-from,11_18_32)_/_0.6)] px-2 py-0.5 text-10 text-[color:rgb(var(--screen-text-sub,143_163_191))]">
            {data.fitMode}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            className="flex items-center gap-1 rounded-sm bg-[color:rgb(var(--screen-bg-from,11_18_32)_/_0.6)] p-2 text-xs text-[color:rgb(var(--screen-text-sub,143_163_191))] transition-colors hover:text-[color:rgb(var(--screen-text,230_237_247))]"
            title={t('screenView.refreshData')}
          >
            <Icon name="refresh" className="text-sm" />
            <span className="hidden sm:inline">{t('screenView.refresh')}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex items-center gap-1 rounded-sm bg-[color:rgb(var(--screen-bg-from,11_18_32)_/_0.6)] p-2 text-xs text-[color:rgb(var(--screen-text-sub,143_163_191))] transition-colors hover:text-[color:rgb(var(--screen-text,230_237_247))]"
            title={isFullscreen ? t('screenView.exitFullscreen') : t('screenView.fullscreenTitle')}
          >
            <Icon name={isFullscreen ? 'fullscreen-exit' : 'fullscreen'} className="text-sm" />
            <span className="hidden sm:inline">{isFullscreen ? t('screenView.exitFullscreen') : t('screenView.fullscreen')}</span>
          </button>
          {mode === 'view' && (
            <button
              type="button"
              onClick={() => setToolbarVisible(false)}
              className="rounded-sm bg-[color:rgb(var(--screen-bg-from,11_18_32)_/_0.6)] p-2 text-xs text-[color:rgb(var(--screen-text-sub,143_163_191))] transition-colors hover:text-[color:rgb(var(--screen-text,230_237_247))]"
              title={t('screenView.hideToolbar')}
            >
              <Icon name="close" className="text-sm" />
            </button>
          )}
        </div>
      </div>

      {/* 核心大屏画布容器：挂 data-screen-theme 让 widgets 的 --screen-* token 生效（§14.4） */}
      <div data-screen-theme={data.theme ?? 'dark'} style={canvasStyle} className="overflow-hidden">
        {data.widgets
          .filter((w) => !w.hidden)
          .map((widget) => (
            <ScreenWidgetWrapper key={widget.id} widget={widget} theme={data.theme ?? 'dark'} />
          ))}
      </div>
    </div>
  );
}

function ScreenWidgetWrapper({ widget, theme }: { widget: Widget; theme: 'dark' | 'light' }) {
  const def = getWidgetDef(widget.type);
  const isVisible = useWidgetVisibility(widget);

  // 非可视组件：不占位，直接挂载执行其后台逻辑（如 Timer）
  if (def.isVisual === false) {
    return (
      <div className="hidden" aria-hidden="true">
        <WidgetRenderer widget={widget} theme={theme} />
      </div>
    );
  }

  // 可视组件：受动态显隐控制
  if (!isVisible) {
    return null;
  }

  return (
    <div
      style={{
        position: 'absolute',
        left: widget.x,
        top: widget.y,
        width: widget.w,
        height: widget.h,
        zIndex: widget.z,
        overflow: 'hidden',
        cursor: widget.option?.events?.length ? 'pointer' : undefined,
        transform: widget.option?.style?.rotate ? `rotate(${widget.option.style.rotate}deg)` : undefined,
        transformOrigin: 'center center',
      }}
      onClick={() => dispatchWidgetEvent(widget, 'click')}
      onDoubleClick={() => dispatchWidgetEvent(widget, 'dblclick')}
      onMouseEnter={() => dispatchWidgetEvent(widget, 'mouseenter')}
      onMouseLeave={() => dispatchWidgetEvent(widget, 'mouseleave')}
    >
      <WidgetRenderer widget={widget} theme={theme} />
    </div>
  );
}

function GlobalToastList() {
  const toasts = useRuntimeStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[9999] flex flex-col items-center gap-2 pointer-events-none">
      {toasts.map((t) => {
        // 大屏运行时 Toast：底色走 §12.1 面板 token，语义色只用描边与文字（§12.2 数据色板与后台解耦）
        const accent: Record<string, string> = {
          success: 'rgb(var(--screen-palette-2, 110 231 183))',
          error: 'rgb(var(--screen-palette-5, 243 104 160))',
          warning: 'rgb(var(--screen-palette-3, 251 191 119))',
          info: 'rgb(var(--screen-palette-1, 77 208 225))',
        };
        const tone = accent[t.type] ?? accent.info;

        return (
          <div
            key={t.id}
            className="flex animate-toast-in items-center gap-2 rounded-sm border px-4 py-2 text-xs font-medium"
            style={{
              background: 'var(--screen-panel, rgb(17 30 52 / .72))',
              borderColor: tone,
              color: tone,
            }}
          >
            <Icon
              name={
                t.type === 'success'
                  ? 'check-circle'
                  : t.type === 'error'
                    ? 'close'
                    : t.type === 'warning'
                      ? 'warning'
                      : 'info'
              }
              className="text-sm shrink-0"
            />
            <span>{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}
