import { useState, type ReactNode } from 'react';
import { BrandLogo, ThemeSwitcher, cn } from 'chestnut';
import { Foundations } from './sections/Foundations';
import { Forms } from './sections/Forms';
import { Feedback } from './sections/Feedback';
import { Data } from './sections/Data';
import { AppShell } from './sections/AppShell';

const SECTIONS: Array<{ key: string; label: string; node: ReactNode }> = [
  { key: 'foundations', label: '基础元件', node: <Foundations /> },
  { key: 'forms', label: '数据录入', node: <Forms /> },
  { key: 'feedback', label: '反馈与浮层', node: <Feedback /> },
  { key: 'data', label: '数据展示', node: <Data /> },
  { key: 'appshell', label: '页面骨架', node: <AppShell /> },
];

export default function App() {
  const [active, setActive] = useState('foundations');
  const current = SECTIONS.find((s) => s.key === active) ?? SECTIONS[0];

  return (
    <div className="flex h-full">
      <aside className="flex w-52 shrink-0 flex-col border-r border-line bg-surface">
        <div className="flex items-center gap-2.5 px-4 py-4">
          <BrandLogo size={26} className="text-ink-brand" />
          <div className="min-w-0">
            <div className="text-base font-semibold leading-5">Chestnut UI</div>
            <div className="text-11 text-ink-3">BigBI 设计体系 · 组件库演示</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-2 py-2">
          {SECTIONS.map((section) => (
            <button
              key={section.key}
              type="button"
              onClick={() => setActive(section.key)}
              className={cn(
                'flex h-8 w-full items-center rounded px-3 text-left text-13 transition-colors',
                section.key === active
                  ? 'bg-brand-subtle font-medium text-ink-brand'
                  : 'text-ink-2 hover:bg-hover hover:text-ink',
              )}
            >
              {section.label}
            </button>
          ))}
        </nav>
        <div className="border-t border-line px-4 py-3 text-11 text-ink-3">
          import {'{ Button }'} from <span className="font-mono text-ink-2">'chestnut'</span>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-header shrink-0 items-center justify-between border-b border-line bg-surface px-6">
          <h1 className="text-lg font-semibold">{current.label}</h1>
          <ThemeSwitcher />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-4xl space-y-6">{current.node}</div>
        </div>
      </main>
    </div>
  );
}
