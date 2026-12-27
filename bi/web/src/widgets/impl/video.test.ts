import { describe, it, expect } from 'vitest';
import { normalizeVideoOption, videoDef, type VideoOption } from './video';

describe('video 视频组件 (M49)', () => {
  it('注册信息：类型 / 分组 / 默认尺寸正确（registry 引入 leaflet，node 环境下不在单测里拉起）', () => {
    expect(videoDef.type).toBe('video');
    expect(videoDef.label).toBe('视频');
    expect(videoDef.group).toBe('media');
    expect(videoDef.slots).toEqual([]);
    expect(videoDef.size).toEqual({ w: 480, h: 270 });
  });

  it('defaults()：自带通用标题段与播放行为默认值（静音 + 控制条开、自动播放关）', () => {
    const { option, dataConfig } = videoDef.defaults();
    const opt = option as VideoOption & { title?: unknown };
    expect(opt.title).toEqual({ show: false, text: '', color: '#e6edf7', fontSize: 14 });
    expect(opt.url).toBe('');
    expect(opt.fit).toBe('contain');
    expect(opt.autoplay).toBe(false);
    expect(opt.muted).toBe(true);
    expect(opt.controls).toBe(true);
    expect(opt.loop).toBe(false);
    expect(dataConfig.kind).toBe('static');
  });

  it('normalizeVideoOption：字段缺失补默认、枚举越界回落、类型错误不炸', () => {
    // 空配置 → 全默认
    const empty = normalizeVideoOption(undefined);
    expect(empty.url).toBe('');
    expect(empty.fit).toBe('contain');
    expect(empty.controls).toBe(true);
    expect(empty.muted).toBe(true);

    // 非法值回落
    const fallback = normalizeVideoOption({ fit: 'stretch', borderRadius: 'big', url: 123 });
    expect(fallback.fit).toBe('contain');
    expect(fallback.url).toBe('');

    // 合法值原样保留
    const kept = normalizeVideoOption({
      url: '/api/files/asset/a.mp4',
      fit: 'cover',
      autoplay: true,
      loop: true,
      muted: false,
    });
    expect(kept.url).toBe('/api/files/asset/a.mp4');
    expect(kept.fit).toBe('cover');
    expect(kept.autoplay).toBe(true);
    expect(kept.loop).toBe(true);
    expect(kept.muted).toBe(false);
  });
});
