/**
 * 授权配额裁剪提示（DOC-04 §1.1 的 `quotaLimit` 字段）。
 *
 * 为什么需要它：降级场景（大配额续成小配额、或企业版换免费版）下库里已有数据不会消失，
 * 列表被裁到授权上限，用户只看到"总条数莫名变少了"。这一行就是那句解释。
 *
 * 两条边界：
 * 1. **只有后端明确给了 `quotaLimit` 才渲染**——它只在"确实裁掉过内容"时出现。
 *    库内 3 条、上限 5 个时后端不带该字段，此时提示"最多显示 5 条"是假信息。
 * 2. 用 `total` 而不是 `list.length` 判断"有数据"没有必要：裁剪发生时 total 已收敛为上限，
 *    提示与页码无关（越界页 list 为空但总数仍报上限，仍应提示）。
 */
import { useTranslation } from 'react-i18next';
import { cn } from 'chestnut';

/**
 * `className` 由调用方传布局类（列表页分页区是 `justify-end` 的 flex，提示靠 `mr-auto` 贴左）。
 * 文案档位固定留在组件里，避免各页漂移。
 */
export function QuotaHint({ limit, className }: { limit?: number; className?: string }) {
  const { t } = useTranslation('common');
  if (!limit || limit <= 0) return null;
  return <div className={cn('text-12 text-ink-3', className)}>{t('pager.quotaClipped', { limit })}</div>;
}
