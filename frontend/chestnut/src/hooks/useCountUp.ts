/**
 * 数字滚动 Hook（countup.js 库驱动的底层能力，M31 初版 / M34 收编为组件底层）。
 * 一般直接使用组件化封装 `components/ui/CountNumber`；需要把滚动挂到
 * 自有元素上时才用本 Hook。
 *
 * 用法：把返回的 ref 挂到数值元素上，countup.js 直接接管元素的文本渲染——
 * - 初始挂载从 0 滚到目标值（startVal 默认 0，大屏开场动效）；
 * - 目标变化经 countUp.update() 从当前显示值平滑续滚（轮询高频刷新自然衔接）；
 * - 字符串 / 非有限数字目标不做动画，直接写文本（数字型字符串先转 number 以保持千分位格式）；
 * - 尊重系统 prefers-reduced-motion，减弱动效偏好下 duration=0 直接出终值。
 *
 * 注意：挂载元素的 React children 必须留空，文本完全由 countup.js 接管，
 * 否则 React 重渲染会覆写滚动帧。
 */
import { useEffect, useRef, type RefObject } from 'react';
import { CountUp, type CountUpOptions } from 'countup.js';

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useCountUp<T extends HTMLElement = HTMLSpanElement>(
  target: number | string,
  options: CountUpOptions = {},
): RefObject<T | null> {
  const ref = useRef<T>(null);
  const instanceRef = useRef<CountUp | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const lastRef = useRef<unknown>(undefined);
  const isNum = typeof target === 'number' && Number.isFinite(target);

  // 字符串 / 非有限值：不动画，直接写文本并丢弃动画实例
  useEffect(() => {
    if (isNum) return;
    instanceRef.current = null;
    lastRef.current = target;
    if (ref.current) ref.current.textContent = String(target);
  }, [target, isNum]);

  // 创建实例：挂载后（或从字符串切回数字后）以当前目标值启动
  useEffect(() => {
    if (!isNum) return;
    const el = ref.current;
    if (!el || instanceRef.current) return;
    const reduced = prefersReducedMotion();
    const base = optionsRef.current;
    const opts: CountUpOptions = reduced ? { ...base, duration: 0, useEasing: false } : base;
    const cu = new CountUp(el, target, opts);
    if (!cu.error) cu.start();
    instanceRef.current = cu;
    lastRef.current = target;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNum]);

  // 目标变化：update 从当前显示值平滑滚到新值
  useEffect(() => {
    if (!isNum || lastRef.current === target) return;
    lastRef.current = target;
    const el = ref.current;
    if (!el) return;
    if (instanceRef.current) {
      instanceRef.current.update(target);
      return;
    }
    const cu = new CountUp(el, target, optionsRef.current);
    if (!cu.error) cu.start();
    instanceRef.current = cu;
  }, [target, isNum]);

  // 卸载清理：停掉进行中的 rAF 动画并释放实例，避免动画继续写已卸载的 DOM 节点
  useEffect(() => {
    return () => {
      instanceRef.current?.reset();
      instanceRef.current = null;
    };
  }, []);

  return ref;
}
