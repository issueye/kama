import { useState } from 'react';
import {
  Badge,
  Button,
  CountNumber,
  ICON_NAMES,
  Icon,
  IconButton,
  Skeleton,
  SkeletonTable,
  Spinner,
  StatusDot,
  Tag,
  Tooltip,
} from 'chestnut';
import { Demo, Row } from './shared';

export function Foundations() {
  const [count, setCount] = useState(2026);

  return (
    <div className="space-y-6">
      <Demo title="Button · 五种语义变体 × 三档尺寸">
        <Row className="mb-3">
          <Button variant="primary" icon="plus">
            新建大屏
          </Button>
          <Button>普通操作</Button>
          <Button variant="outline">描边</Button>
          <Button variant="ghost">幽灵</Button>
          <Button variant="danger" icon="trash">
            删除
          </Button>
        </Row>
        <Row className="mb-3">
          <Button size="sm">小型 sm</Button>
          <Button size="md">默认 md</Button>
          <Button size="lg">大型 lg</Button>
          <Button iconEnd="chevron-down">下拉提交</Button>
        </Row>
        <Row>
          <Button loading>加载中</Button>
          <Button disabled>禁用</Button>
          <Button variant="primary" block className="w-64">
            块级按钮（block）
          </Button>
        </Row>
      </Demo>

      <Demo title="IconButton / Spinner / Skeleton / StatusDot">
        <Row className="mb-4">
          <IconButton icon="settings" label="设置" />
          <IconButton icon="refresh" label="刷新" variant="brand" />
          <IconButton icon="trash" label="删除" variant="danger" />
          <IconButton icon="edit" label="编辑" variant="ghost" size="sm" />
          <Spinner size={16} />
          <StatusDot tone="success" text="运行中" />
          <StatusDot tone="warning" text="已下线" />
          <StatusDot tone="neutral" text="草稿" />
        </Row>
        <div className="mb-4 w-72">
          <Skeleton rows={3} />
        </div>
        <div className="w-full">
          <SkeletonTable rows={2} />
        </div>
      </Demo>

      <Demo title="Icon · 内置线性图标库（91 个，跟随 currentColor）">
        <div className="grid grid-cols-12 gap-2 text-ink-2">
          {ICON_NAMES.slice(0, 36).map((name) => (
            <Tooltip key={name} content={name} placement="top">
              <button
                type="button"
                aria-label={name}
                className="flex size-9 items-center justify-center rounded border border-line transition-colors hover:bg-hover hover:text-ink-brand"
              >
                <Icon name={name} size={17} />
              </button>
            </Tooltip>
          ))}
        </div>
      </Demo>

      <Demo title="Tag / Badge · 状态语义色">
        <Row className="mb-3">
          {(['neutral', 'brand', 'success', 'warning', 'danger', 'info'] as const).map((tone) => (
            <Tag key={tone} tone={tone}>
              {tone}
            </Tag>
          ))}
        </Row>
        <Row className="items-center gap-6">
          <Badge count={9} tone="brand">
            <IconButton icon="grid" label="消息" />
          </Badge>
          <Badge count={99} tone="danger">
            <IconButton icon="users" label="待办" />
          </Badge>
          <Badge count={120} max={99} tone="warning">
            <IconButton icon="filter" label="过滤" />
          </Badge>
          <Badge dot tone="danger">
            <IconButton icon="settings" label="设置" />
          </Badge>
          <div className="ml-4 flex items-center gap-2 text-13 text-ink-2">
            <span>独立数字：</span>
            <Badge count={5} tone="brand" />
            <Badge count={88} tone="neutral" />
            <Badge dot tone="success" />
            <span className="text-xs">运行中</span>
          </div>
        </Row>
      </Demo>

      <Demo title="CountNumber · 数字滚动（countup.js 驱动）">
        <Row>
          <div className="text-3xl font-semibold text-ink tabular">
            <CountNumber value={count} separator="," />
          </div>
          <Button size="sm" icon="refresh" onClick={() => setCount((v) => v + 137)}>
            变更数值
          </Button>
          <div className="text-3xl font-semibold text-ink-3 tabular">
            <CountNumber value={98.6} decimalPlaces={1} suffix="%" />
          </div>
        </Row>
      </Demo>

      <Demo title="Tooltip · 四向浮层提示">
        <Row>
          {(['top', 'bottom', 'left', 'right'] as const).map((placement) => (
            <Tooltip key={placement} content={`提示：${placement}`} placement={placement}>
              <Button variant="outline">{placement}</Button>
            </Tooltip>
          ))}
        </Row>
      </Demo>
    </div>
  );
}
