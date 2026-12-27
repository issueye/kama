/**
 * JavaScript 脚本编辑器（CodeMirror 6）。
 *
 * 提供行号、语法高亮、括号匹配/自动闭合、代码折叠、行内搜索（Ctrl+F）与选区多光标。
 * 配色全部引用设计 token（DOC-05 §14.1 的 RGB 三元组变量），明暗跟随 theme store 的
 * mode 重建主题扩展；仅用于数据集脚本编辑等 JS 场景。
 */
import { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as tag } from '@lezer/highlight';

import { useTheme } from 'chestnut';

const rgb = (v: string) => `rgb(var(--${v}))`;
const rgbA = (v: string, a: number) => `rgb(var(--${v}) / ${a})`;

function buildTheme(dark: boolean, maxHeight: string) {
  return EditorView.theme({
    '&': {
      fontSize: '13px',
      fontFamily: 'var(--font-mono)',
      backgroundColor: rgb('bg-canvas'),
      color: rgb('text-primary'),
    },
    '&.cm-focused': { outline: 'none' },
    // 编辑器随内容增高，到上限后 cm-scroller 出垂直/水平滚动条；不依赖父级固定高度（CodeMirror 在 flex 容器易失高）
    '.cm-scroller': { overflow: 'auto', maxHeight, lineHeight: '1.4' },
    '.cm-gutters': {
      backgroundColor: rgb('bg-sunken'),
      color: rgb('text-disabled'),
      border: 'none',
    },
    '.cm-activeLineGutter': { color: rgb('text-secondary'), backgroundColor: 'transparent' },
    '.cm-activeLine': { backgroundColor: rgbA(dark ? 'n-400' : 'n-500', 0.12) },
    '.cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: rgbA(dark ? 'blue-400' : 'blue-600', 0.24),
    },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: rgb('brand-bg') },
    '.cm-placeholder': { color: rgb('text-disabled') },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 12px', minWidth: '36px' },
    '.cm-foldGutter .cm-gutterElement': { padding: '0 4px' },
    '.cm-matchingBracket': {
      backgroundColor: rgbA(dark ? 'blue-400' : 'blue-600', 0.28),
      outline: 'none',
    },
  });
}

function buildHighlight(dark: boolean): HighlightStyle {
  return HighlightStyle.define([
    { tag: [tag.comment, tag.lineComment, tag.blockComment], color: rgb('text-disabled'), fontStyle: 'italic' },
    { tag: [tag.keyword, tag.controlKeyword, tag.operatorKeyword, tag.modifier], color: rgb(dark ? 'blue-400' : 'blue-600') },
    { tag: [tag.string, tag.regexp], color: rgb(dark ? 'orange-400' : 'orange-600') },
    { tag: [tag.number, tag.bool, tag.null], color: rgb(dark ? 'pink-400' : 'pink-500') },
    { tag: [tag.function(tag.variableName), tag.standard(tag.variableName)], color: rgb(dark ? 'blue-300' : 'blue-600') },
    { tag: [tag.propertyName, tag.local(tag.variableName)], color: rgb('text-primary') },
    { tag: [tag.operator, tag.punctuation, tag.bracket], color: rgb('text-tertiary') },
    { tag: [tag.definition(tag.variableName)], color: rgb(dark ? 'text-primary' : 'text-primary') },
    { tag: [tag.self, tag.meta], color: rgb('text-secondary') },
  ]);
}

export interface ScriptEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** 编辑器最大高度（CSS 值），超出在 cm-scroller 内垂直滚动 */
  maxHeight?: string;
  placeholder?: string;
}

export default function ScriptEditor({ value, onChange, maxHeight = '60vh', placeholder }: ScriptEditorProps) {
  const { mode } = useTheme();
  const dark = mode === 'dark';

  const extensions = useMemo(
    () => [javascript(), EditorView.lineWrapping, buildTheme(dark, maxHeight), syntaxHighlighting(buildHighlight(dark))],
    [dark, maxHeight],
  );

  return (
    <div className="w-full overflow-hidden rounded-lg border border-line">
      <CodeMirror
        value={value}
        onChange={(v) => onChange(v)}
        extensions={extensions}
        height="auto"
        placeholder={placeholder}
        basicSetup={{
          foldGutter: true,
          highlightActiveLine: true,
          highlightActiveLineGutter: true,
          bracketMatching: true,
          closeBrackets: true,
          autocompletion: true,
          searchKeymap: true,
        }}
      />
    </div>
  );
}
