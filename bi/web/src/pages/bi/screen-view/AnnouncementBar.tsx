/**
 * 投放页公告悬浮滚动条（DOC-04 §3.16 #84）：
 * - 仅投放视图（view）渲染，悬浮于视口顶部 / 底部，不随画布缩放、不遮挡交互（pointer-events:none）；
 * - 30s 轮询服务端 active 接口，公告发布 / 修改 / 停用自动生效，无需刷新大屏；
 * - 同位置多条公告按服务端顺序拼接，内容复制两份实现无缝循环滚动，速度由公告配置决定。
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { activeAnnouncements, publishAnnouncements } from '@/api/announcement';
import { buildAnnouncementBars, type AnnouncementBarModel } from '@/types/announcement';

/** 轮询间隔：公告对时效不敏感，30s 足够且服务端零状态 */
export const ANNOUNCE_POLL_INTERVAL_MS = 30_000;

export interface AnnouncementBarProps {
  /** 大屏数字 id，登录链路的 #84 用它定位公告 */
  screenId: number;
  /** 投放通道（§3.19）：与 publishToken 同时非空时改走免登录 #101 端点 */
  publishCode?: string;
  publishToken?: string;
}

export function AnnouncementBar({ screenId, publishCode, publishToken }: AnnouncementBarProps) {
  const [bars, setBars] = useState<AnnouncementBarModel[]>([]);

  useEffect(() => {
    const code = publishCode ?? '';
    const token = publishToken ?? '';
    const usePublish = code !== '' && token !== '';
    if (!usePublish && !screenId) return;
    let alive = true;
    const load = (): void => {
      const pending = usePublish
        ? publishAnnouncements(code, token, { silent: true })
        : activeAnnouncements(screenId, { silent: true });
      pending
        .then((res) => {
          if (alive) setBars(buildAnnouncementBars(res.items));
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, ANNOUNCE_POLL_INTERVAL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [screenId, publishCode, publishToken]);

  if (bars.length === 0) return null;

  return (
    <>
      <style>{ANNOUNCE_KEYFRAMES}</style>
      {bars.map((bar) => (
        <AnnounceMarquee key={bar.position} bar={bar} />
      ))}
    </>
  );
}

function AnnounceMarquee({ bar }: { bar: AnnouncementBarModel }) {
  const { t } = useTranslation('bi');
  const trackRef = useRef<HTMLDivElement>(null);
  // speed 的语义是「1000px 内容宽滚动一圈的基准秒数」：内容更宽时按比例放大单圈时长，观感速度恒定
  const [duration, setDuration] = useState(bar.speed);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      const half = el.scrollWidth / 2;
      if (half > 0) setDuration(Math.max(bar.speed, Math.round((bar.speed * half) / 1000)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [bar.speed, bar.content]);

  return (
    <div
      className="pointer-events-none fixed left-0 right-0 z-40 flex items-center overflow-hidden shadow-lg"
      style={{
        ...(bar.position === 'top' ? { top: 0 } : { bottom: 0 }),
        backgroundColor: bar.bgColor,
        color: bar.textColor,
      }}
      role="marquee"
      aria-label={t('screenView.announcement')}
    >
      <div
        ref={trackRef}
        className="bi-announce-track inline-flex whitespace-nowrap"
        style={{ fontSize: bar.fontSize, animationDuration: `${duration}s` }}
      >
        <span className="shrink-0 py-1.5 pl-6 pr-12">{bar.content}</span>
        <span className="shrink-0 py-1.5 pl-6 pr-12" aria-hidden="true">
          {bar.content}
        </span>
      </div>
    </div>
  );
}

const ANNOUNCE_KEYFRAMES = `
@keyframes bi-announce-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}
.bi-announce-track {
  animation-name: bi-announce-marquee;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  will-change: transform;
}
`;
