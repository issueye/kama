/** 统一动效配置纯函数单测（M32：anime.js 入场动画参数构建） */
import { describe, expect, it } from 'vitest';
import { DEFAULT_ANIMATION, buildEntranceParams, normalizeAnimation } from './animation';

describe('normalizeAnimation', () => {
  it('缺省回落默认值（存量组件零配置即获得淡入动效）', () => {
    expect(normalizeAnimation(undefined)).toEqual({ ...DEFAULT_ANIMATION, replayToken: 0 });
    expect(normalizeAnimation({}).enabled).toBe(true);
  });

  it('非法字段回落默认，数值钳制到合法区间', () => {
    const weird = normalizeAnimation({ type: 'weird' as never, easing: 'nope' as never, duration: 99999, delay: -5, distance: 1 });
    expect(weird.type).toBe('fade');
    expect(weird.easing).toBe('outQuad');
    expect(weird.duration).toBe(5000);
    expect(weird.delay).toBe(0);
    expect(weird.distance).toBe(10);
  });

  it('显式关闭动效保留', () => {
    expect(normalizeAnimation({ enabled: false }).enabled).toBe(false);
  });
});

describe('buildEntranceParams', () => {
  const base = { duration: 800, delay: 0 };

  it('关闭或 none → null（不播动效）', () => {
    expect(buildEntranceParams({ ...DEFAULT_ANIMATION, enabled: false })).toBeNull();
    expect(buildEntranceParams(normalizeAnimation({ type: 'none' }))).toBeNull();
  });

  it('fade 仅透明度；slide 方向符号正确（slideUp 从下方进入）', () => {
    const fade = buildEntranceParams(normalizeAnimation({ type: 'fade' }))!;
    expect(fade.opacity).toEqual([0, 1]);
    expect(Object.keys(fade).filter((k) => k === 'translateX' || k === 'translateY')).toHaveLength(0);

    const left = buildEntranceParams(normalizeAnimation({ type: 'slideLeft', distance: 100 }))!;
    expect(left.translateX).toEqual([-100, 0]);
    const up = buildEntranceParams(normalizeAnimation({ type: 'slideUp' }))!;
    expect(up.translateY).toEqual([60, 0]);
    const down = buildEntranceParams(normalizeAnimation({ type: 'slideDown' }))!;
    expect(down.translateY).toEqual([-60, 0]);
  });

  it('zoom/rotate 形态正确', () => {
    expect(buildEntranceParams(normalizeAnimation({ type: 'zoom' }))!.scale).toEqual([0.5, 1]);
    expect(buildEntranceParams(normalizeAnimation({ type: 'rotate' }))!.rotate).toEqual([-180, 0]);
  });

  it('bounce 强制 outBounce 缓动', () => {
    const bounce = buildEntranceParams(normalizeAnimation({ type: 'bounce', easing: 'linear' }))!;
    expect(bounce.ease).toBe('outBounce');
    expect(bounce.duration).toBe(base.duration);
  });
});
