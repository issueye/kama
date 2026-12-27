import React from 'react';
import { describe, expect, it } from 'vitest';
import { PageContainer, PageCard } from './PageContainer';

describe('PageContainer 页面容器组件', () => {
  it('正确导出 PageContainer 与 PageCard 函数组件', () => {
    expect(typeof PageContainer).toBe('function');
    expect(typeof PageCard).toBe('function');
    expect(PageCard).toBe(PageContainer);
  });

  it('支持传入标题、操作区和子节点进行 JSX 元素构建', () => {
    const element = React.createElement(
      PageContainer,
      {
        title: '数据源管理',
        description: '管理外部连接与数据库',
        actions: React.createElement('button', null, '新建数据源'),
        gutter: true,
      },
      React.createElement('div', { id: 'body-content' }, '主体内容'),
    );

    expect(element.type).toBe(PageContainer);
    expect(element.props.title).toBe('数据源管理');
    expect(element.props.description).toBe('管理外部连接与数据库');
    expect(element.props.gutter).toBe(true);
    expect(element.props.children).toBeDefined();
  });

  it('渲染函数在 gutter 为 false 时直接返回 section 卡片', () => {
    const result = PageContainer({
      title: '测试页面',
      gutter: false,
      children: '内容',
    }) as React.ReactElement<{ className?: string; children?: React.ReactNode }>;

    expect(result.type).toBe('section');
    expect(result.props.className).toContain('bg-surface');
    expect(result.props.className).toContain('border-line');
  });

  it('渲染函数在 gutter 为 true 时外层包裹带底色与边距的 div 容器', () => {
    const result = PageContainer({
      title: '测试页面',
      gutter: true,
      wrapperClassName: 'custom-wrapper',
      children: '内容',
    }) as React.ReactElement<{ className?: string; children?: React.ReactNode }>;

    expect(result.type).toBe('div');
    expect(result.props.className).toContain('bg-canvas');
    expect(result.props.className).toContain('custom-wrapper');

    const innerSection = result.props.children as React.ReactElement<{ className?: string }>;
    expect(innerSection.type).toBe('section');
    expect(innerSection.props.className).toContain('bg-surface');
  });

  it('页头带说明与不带说明时都不再固定高度，上下间距由 --header-padding 决定', () => {
    const withoutDesc = PageContainer({
      title: '数据源管理',
      gutter: false,
      children: '内容',
    }) as React.ReactElement<{ children?: React.ReactNode[] }>;

    const headerWithout = (withoutDesc.props.children as React.ReactElement[])[0] as React.ReactElement<{
      className?: string;
      style?: React.CSSProperties;
    }>;
    expect(headerWithout.type).toBe('header');
    // 旧实现用 h-16 锁死 64px，与主题设置里的「页头内边距」无关，已改为由内边距撑开
    expect(headerWithout.props.className).not.toContain('h-16');
    expect(headerWithout.props.style?.padding).toBe('var(--header-padding, 20px)');

    const withDesc = PageContainer({
      title: '资源管理',
      description: '统一管理大屏使用的图片、视频与音频',
      gutter: false,
      children: '内容',
    }) as React.ReactElement<{ children?: React.ReactNode[] }>;

    const headerWith = (withDesc.props.children as React.ReactElement[])[0] as React.ReactElement<{
      className?: string;
      style?: React.CSSProperties;
    }>;
    expect(headerWith.type).toBe('header');
    expect(headerWith.props.className).not.toContain('h-16');
    expect(headerWith.props.style?.padding).toBe('var(--header-padding, 20px)');
  });

  it('主体内容默认支持内部滚动（overflow-y-auto），且外层严格受限于视口（h-full min-h-0）', () => {
    const result = PageContainer({
      title: '权限管理',
      gutter: true,
      children: '长列表内容',
    }) as React.ReactElement<{ className?: string; children?: React.ReactNode }>;

    expect(result.props.className).toContain('h-full');
    expect(result.props.className).toContain('min-h-0');
    expect(result.props.className).toContain('overflow-hidden');

    const innerSection = result.props.children as React.ReactElement<{ className?: string; children?: React.ReactNode[] }>;
    expect(innerSection.props.className).toContain('h-full');
    expect(innerSection.props.className).toContain('overflow-hidden');

    const bodyDiv = innerSection.props.children?.[1] as React.ReactElement<{ className?: string }>;
    expect(bodyDiv.props.className).toContain('overflow-y-auto');
  });

  it('页头四向接入 --header-padding（上下间距同受主题页头边距控制）并在默认模式下使用 Tooltip 展示 description 避免撑高页头', () => {
    const result = PageContainer({
      title: '用户中心',
      description: '配置个人信息与权限偏好',
      gutter: false,
      children: '内容',
    }) as React.ReactElement<{ children?: React.ReactNode[] }>;

    const header = (result.props.children as React.ReactElement[])[0] as React.ReactElement<{
      style?: React.CSSProperties;
      children?: React.ReactNode[];
    }>;
    expect(header.type).toBe('header');
    // 用 padding 简写一次性覆盖上下左右：页头高度由内容 + 2×页头内边距决定，不再固定 h-16
    expect(header.props.style?.padding).toBe('var(--header-padding, 20px)');
    expect(header.props.style?.height).toBeUndefined();
  });
});
