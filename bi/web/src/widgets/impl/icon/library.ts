/**
 * 大屏内置图标库（离线可用）。
 * 图形数据 100% 内嵌打包：基础集直接复用全站图标 components/common/Icon.tsx 的 ICON_PATHS，
 * 扩充集为同风格手绘 24×24 stroke 图标；运行时零网络请求、零字体文件、零 CDN。
 * 同时提供单图标独立 SVG 导出与全库 JSON 导出（下载图标库文件）。
 */
import { ICON_PATHS } from 'chestnut';

/** 图标分类（选择器里的筛选 chips 顺序即此顺序） */
export type IconCategory = 'ui' | 'arrow' | 'chart' | 'shape' | 'device' | 'comm' | 'weather' | 'business';

export const ICON_CATEGORIES: ReadonlyArray<{ key: IconCategory; label: string }> = [
  { key: 'ui', label: '界面系统' },
  { key: 'arrow', label: '方向箭头' },
  { key: 'chart', label: '数据图表' },
  { key: 'shape', label: '形状符号' },
  { key: 'device', label: '媒体设备' },
  { key: 'comm', label: '通信连接' },
  { key: 'weather', label: '天气自然' },
  { key: 'business', label: '业务场景' },
];

const CATEGORY_ORDER = new Map(ICON_CATEGORIES.map((c, i) => [c.key, i]));

export interface IconMeta {
  /** 图标唯一名（同时是 widget option.icon 的取值） */
  name: string;
  /** SVG path d 字符串（24×24 viewBox，stroke 风格，跟随 currentColor） */
  d: string;
  category: IconCategory;
  /** 检索关键词（中英文，空格分隔；含分类中文名便于全文搜） */
  keywords: string;
}

/** 基础集（Icon.tsx）的分类归属与中文关键词 */
const BASE_SPECS: Record<string, [IconCategory, string]> = {
  /* 界面系统 */
  dashboard: ['ui', '仪表盘 工作台 panel'],
  home: ['ui', '首页 主页 房子 home'],
  menu: ['ui', '菜单 汉堡 list'],
  'menu-fold': ['ui', '菜单 收起 折叠'],
  'menu-unfold': ['ui', '菜单 展开 展开'],
  settings: ['ui', '设置 配置 齿轮 config'],
  user: ['ui', '用户 账号 人 person'],
  users: ['ui', '用户组 团队 多人 team'],
  role: ['ui', '角色 权限组'],
  shield: ['ui', '盾牌 安全 防护 security'],
  permission: ['ui', '权限 授权 控制'],
  lock: ['ui', '锁 密码 加锁 安全'],
  unlock: ['ui', '解锁 开锁'],
  logout: ['ui', '退出 登出 注销'],
  eye: ['ui', '眼睛 可见 显示 查看 visibility'],
  'eye-off': ['ui', '隐藏 不可见 眼睛'],
  more: ['ui', '更多 省略号 点'],
  search: ['ui', '搜索 查找 放大镜 find'],
  refresh: ['ui', '刷新 重新加载 reload 同步'],
  plus: ['ui', '加 添加 新增 create'],
  close: ['ui', '关闭 叉 叉号 remove'],
  check: ['ui', '对 勾 选中 完成 done'],
  sun: ['ui', '太阳 白天 日间 亮'],
  moon: ['ui', '月亮 夜间 暗'],
  edit: ['ui', '编辑 修改 铅笔'],
  trash: ['ui', '删除 垃圾桶 remove'],
  copy: ['ui', '复制 副本 clone'],
  download: ['ui', '下载 保存到本地'],
  upload: ['ui', '上传 上载'],
  filter: ['ui', '筛选 过滤 漏斗'],
  save: ['ui', '保存 存盘'],
  link: ['ui', '链接 超链接 url'],
  grid: ['ui', '宫格 网格 四宫格'],
  list: ['ui', '列表 清单 rows'],
  fullscreen: ['ui', '全屏 放大'],
  'fullscreen-exit': ['ui', '退出全屏 还原'],
  drag: ['ui', '拖拽 移动手柄'],
  screen: ['ui', '屏幕 大屏 显示器'],
  layout: ['ui', '布局 版式 排版'],
  preview: ['ui', '预览 查看'],
  publish: ['ui', '发布 上线 输出'],
  template: ['ui', '模板 样式 卡片'],
  color: ['ui', '颜色 调色 填色'],
  layer: ['ui', '图层 层级 叠放'],
  folder: ['ui', '文件夹 目录'],
  param: ['ui', '参数 配置项'],
  tree: ['ui', '树 层级结构 结点'],
  info: ['ui', '信息 提示 说明 状态'],
  warning: ['ui', '警告 告警 三角 危险 alert'],
  error: ['ui', '错误 失败 叉 圆 fail'],
  success: ['ui', '成功 对勾 完成 ok'],
  clock: ['ui', '时钟 时间 表 watch'],
  /* 数据图表 */
  database: ['chart', '数据库 存储 库'],
  datasource: ['chart', '数据源 连接 库'],
  dataset: ['chart', '数据集 文件 报表'],
  sql: ['chart', '查询 数据库 语言 script'],
  api: ['chart', '接口 调用 代码 code'],
  chart: ['chart', '图表 统计 分析'],
  line: ['chart', '折线 趋势 curve'],
  bar: ['chart', '柱状 条形 柱图'],
  pie: ['chart', '饼图 环形 占比'],
  area: ['chart', '面积 填充 走势'],
  scatter: ['chart', '散点 气泡'],
  radar: ['chart', '雷达 蜘蛛 象限'],
  gauge: ['chart', '仪表 盘 转速'],
  funnel: ['chart', '漏斗 转化'],
  ranking: ['chart', '排名 榜 榜单'],
  table: ['chart', '表格 明细 grid'],
  stat: ['chart', '指标 统计 数值 卡片'],
  indicator: ['chart', '指示器 状态灯 圆'],
  kpi: ['chart', '关键指标 考核 曲线'],
  text: ['chart', '文本 文字 段落 字'],
  title: ['chart', '标题 大字'],
  time: ['chart', '时间 日期 时钟'],
  image: ['chart', '图片 照片 图像 picture'],
  iframe: ['chart', '内嵌 网页 框架 embed'],
  border: ['chart', '边框 框 矩形'],
  decoration: ['shape', '装饰 星 装点 五角星'],
  /* 归入箭头方向便于检索 */
  'chevron-up': ['arrow', '上 箭头 展开'],
  'chevron-down': ['arrow', '下 箭头 收起'],
  'chevron-left': ['arrow', '左 箭头'],
  'chevron-right': ['arrow', '右 箭头'],
  'arrow-left': ['arrow', '左箭头 向左'],
  'arrow-right': ['arrow', '右箭头 向右'],
  'external-link': ['arrow', '外链 跳出 新窗口'],
};

/**
 * 扩充集：与基础集同风格的手绘 24×24 stroke 图标（来源按类别分组，形状用几何构造保证正确性）。
 * 新增图标只需在对应分类里追加一条 IconMeta。
 */
const EXTRA_ICONS: IconMeta[] = [
  /* ---------- 方向箭头 ---------- */
  { name: 'arrow-up', category: 'arrow', keywords: '上箭头 向上', d: 'M12 19V5m0 0-6 6m6-6 6 6' },
  { name: 'arrow-down', category: 'arrow', keywords: '下箭头 向下', d: 'M12 5v14m0 0 6-6m-6 6-6-6' },
  { name: 'arrow-up-right', category: 'arrow', keywords: '右上 右上箭头 ↗', d: 'M7 17 17 7m0 0H9m8 0v8' },
  { name: 'arrow-up-left', category: 'arrow', keywords: '左上 左上箭头 ↖', d: 'M17 17 7 7m0 0h8M7 7v8' },
  { name: 'arrow-down-right', category: 'arrow', keywords: '右下 右下箭头 ↘', d: 'M7 7l10 10m0 0h-8m8 0v-8' },
  { name: 'arrow-down-left', category: 'arrow', keywords: '左下 左下箭头 ↙', d: 'M17 7 7 17m0 0h8M7 17v-8' },
  { name: 'caret-up', category: 'arrow', keywords: '上三角 实心方向 上', d: 'M7 14.5l5-5 5 5' },
  { name: 'caret-down', category: 'arrow', keywords: '下三角 实心方向 下', d: 'M7 9.5l5 5 5-5' },
  { name: 'caret-left', category: 'arrow', keywords: '左三角 实心方向 左', d: 'M14.5 7l-5 5 5 5' },
  { name: 'caret-right', category: 'arrow', keywords: '右三角 实心方向 右', d: 'M9.5 7l5 5-5 5' },
  { name: 'chevrons-left', category: 'arrow', keywords: '双左箭头 双箭头 快退', d: 'M11 7l-5 5 5 5m7-10-5 5 5 5' },
  { name: 'chevrons-right', category: 'arrow', keywords: '双右箭头 双箭头 快进', d: 'M13 7l5 5-5 5m-7-10 5 5-5 5' },
  { name: 'chevrons-up', category: 'arrow', keywords: '双上箭头 收起 顶部', d: 'M7 11.5l5-5 5 5M7 17.5l5-5 5 5' },
  { name: 'chevrons-down', category: 'arrow', keywords: '双下箭头 展开 底部', d: 'M7 12.5l5 5 5-5M7 6.5l5 5 5-5' },
  { name: 'exchange', category: 'arrow', keywords: '互换 交换 双向 转换', d: 'M4 8h14m0 0-3.5-3.5M18 8l-3.5 3.5M20 16H6m0 0 3.5-3.5M6 16l3.5 3.5' },
  { name: 'transfer-vertical', category: 'arrow', keywords: '上下转移 对调 排序', d: 'M8 20V7m0 0L5 10m3-3 3 3M16 4v13m0 0 3-3m-3 3-3-3' },
  { name: 'undo', category: 'arrow', keywords: '撤销 回退 上一步', d: 'M8 5 4 9l4 4M4 9h10a6 6 0 0 1 6 6 6 6 0 0 1-6 6h-4' },
  { name: 'redo', category: 'arrow', keywords: '重做 下一步 恢复', d: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0-6 6 6 6 0 0 0 6 6h4' },
  { name: 'move', category: 'arrow', keywords: '移动 四向 位移 pan', d: 'M12 3v18M3 12h18M12 3 9 6m3-3 3 3M12 21l-3-3m3 3 3-3M3 12l3-3m-3 3 3 3M21 12l-3-3m3 3-3 3' },
  { name: 'corner-down-right', category: 'arrow', keywords: '拐角 右下转折 分支', d: 'M4 5v6a3 3 0 0 0 3 3h12m0 0-4-4m4 4-4 4' },

  /* ---------- 形状符号 ---------- */
  { name: 'square', category: 'shape', keywords: '方形 矩形 正方形', d: 'M5 5h14v14H5z' },
  { name: 'circle-shape', category: 'shape', keywords: '圆形 圆圈 正圆', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
  { name: 'triangle', category: 'shape', keywords: '三角形 形状', d: 'M12 4l9 15H3z' },
  { name: 'diamond', category: 'shape', keywords: '菱形 菜单 45度', d: 'M12 3l9 9-9 9-9-9z' },
  { name: 'hexagon', category: 'shape', keywords: '六边形 蜂窝 科技', d: 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z' },
  { name: 'pentagon', category: 'shape', keywords: '五边形 形状', d: 'M12 3l8.5 6.2-3.2 9.8H6.7L3.5 9.2z' },
  { name: 'star', category: 'shape', keywords: '星 五角星 收藏 favorite', d: 'M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8L3.5 9.7l5.9-.9z' },
  { name: 'heart', category: 'shape', keywords: '心 心形 喜欢 收藏 like', d: 'M12 20.5C6 16 3.5 12.5 3.5 9.5a4.5 4.5 0 0 1 8.5-2 4.5 4.5 0 0 1 8.5 2c0 3-2.5 6.5-8.5 11z' },
  { name: 'plus-circle', category: 'shape', keywords: '加号圆 添加圈 新增', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8' },
  { name: 'minus-circle', category: 'shape', keywords: '减号圆 移除圈', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8' },
  { name: 'percent', category: 'shape', keywords: '百分号 比率 折扣', d: 'M19 5 5 19M7.5 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm9 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z' },
  { name: 'flag', category: 'shape', keywords: '旗 旗帜 标记 标旗', d: 'M5 21V4m0 1h12l-2.5 4L17 13H5' },
  { name: 'bookmark', category: 'shape', keywords: '书签 收藏 标记', d: 'M6 4h12v17l-6-4-6 4z' },
  { name: 'pin', category: 'shape', keywords: '定位 地点 位置 标 pin', d: 'M12 21s-6-5.7-6-10a6 6 0 1 1 12 0c0 4.3-6 10-6 10zm0-7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z' },
  { name: 'hashtag', category: 'shape', keywords: '井号 话题 标签 tag', d: 'M9.5 4 8 20m8-16-1.5 16M4.5 9h16M3.5 15h16' },

  /* ---------- 媒体设备 ---------- */
  { name: 'play', category: 'device', keywords: '播放 开始 播放键', d: 'M7 4.5v15l13-7.5z' },
  { name: 'pause', category: 'device', keywords: '暂停 停顿 双竖线', d: 'M8.5 5v14M15.5 5v14' },
  { name: 'stop', category: 'device', keywords: '停止 方块 halt', d: 'M6.5 6.5h11v11h-11z' },
  { name: 'skip-back', category: 'device', keywords: '上一个 快退 回放', d: 'M18 5v14L8 12zM6 5v14' },
  { name: 'skip-forward', category: 'device', keywords: '下一个 快进', d: 'M6 5v14l10-7zM18 5v14' },
  { name: 'volume', category: 'device', keywords: '音量 声音 喇叭 speaker', d: 'M4 9.5v5h3.5L13 19V5L7.5 9.5H4zM16 9.5a4 4 0 0 1 0 5m2.5-8a7.5 7.5 0 0 1 0 11' },
  { name: 'volume-off', category: 'device', keywords: '静音 关声音 喇叭叉', d: 'M4 9.5v5h3.5L13 19V5L7.5 9.5H4zM16.5 9.5l5 5m0-5-5 5' },
  { name: 'mic', category: 'device', keywords: '麦克风 话筒 录音 语音', d: 'M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 0 0-7 0v5A3.5 3.5 0 0 0 12 15zM6 11a6 6 0 0 0 12 0M12 17.5V21' },
  { name: 'camera', category: 'device', keywords: '相机 拍照 照相机', d: 'M4 8h3.2L9.5 5.5h5L16.8 8H20v11H4V8zm8 8.5a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5z' },
  { name: 'video', category: 'device', keywords: '视频 摄像 摄像机 录像', d: 'M3.5 7h12v10h-12zM15.5 10.5 21 7.5v9l-5.5-3' },
  { name: 'monitor', category: 'device', keywords: '显示器 电脑 屏幕 monitor', d: 'M3.5 5h17v11h-17zM9 20h6M12 16v4' },
  { name: 'phone', category: 'device', keywords: '手机 移动端 电话', d: 'M8 3h8v18H8zM11 17.5h2' },
  { name: 'headphones', category: 'device', keywords: '耳机 听 音频', d: 'M4 15a8 8 0 0 1 16 0M4 15v3.5A1.5 1.5 0 0 0 5.5 20H7v-5H4zm16 0v3.5a1.5 1.5 0 0 1-1.5 1.5H17v-5h3z' },
  { name: 'printer', category: 'device', keywords: '打印机 打印 纸', d: 'M7 8V4h10v4M5 8h14a1 1 0 0 1 1 1v6h-4M5 8a1 1 0 0 0-1 1v6h4m0-3h8v8H8z' },
  { name: 'battery', category: 'device', keywords: '电池 电量 充电', d: 'M2.5 9h15.5v6H2.5zm15.5 1.5H21v3h-3z' },
  { name: 'plug', category: 'device', keywords: '插头 电源 接电', d: 'M9 3v5m6-5v5M7 8h10v3.5a5 5 0 0 1-10 0V8zm5 8.5V21' },

  /* ---------- 通信连接 ---------- */
  { name: 'wifi', category: 'comm', keywords: '无线 网络 wifi 信号', d: 'M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M9.8 16.2a4 4 0 0 1 4.4 0M12 19.5h.01' },
  { name: 'wifi-off', category: 'comm', keywords: '断网 无网络 wifi 关', d: 'M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M9.8 16.2a4 4 0 0 1 4.4 0M12 19.5h.01M4 4l16 16' },
  { name: 'signal', category: 'comm', keywords: '信号 强度 柱状信号', d: 'M5 19v-4M9.7 19V11M14.3 19V7M19 19V4' },
  { name: 'bluetooth', category: 'comm', keywords: '蓝牙 蓝牙连接', d: 'M7 7.5l10 9L12 21V3l5 4.5-10 9' },
  { name: 'globe', category: 'comm', keywords: '地球 全球 网络 互联网 web', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.4 3.8 5.4 3.8 9s-1.3 6.6-3.8 9c-2.5-2.4-3.8-5.4-3.8-9S9.5 5.4 12 3z' },
  { name: 'send', category: 'comm', keywords: '发送 纸飞机 投递', d: 'M21 3 3 10.5l7 3m11-10.5-6 18-4.5-8.5m10.5-9.5L10 13.5' },
  { name: 'mail', category: 'comm', keywords: '邮件 信封 邮箱 email', d: 'M3.5 5.5h17v13h-17zM4 6.5l8 6 8-6' },
  { name: 'chat', category: 'comm', keywords: '聊天 消息 对话 评论 bubble', d: 'M4 5h16v11H10l-4.5 3.5V16H4zM8 10.5h.01M12 10.5h.01M16 10.5h.01' },
  { name: 'bell', category: 'comm', keywords: '铃 铃铛 通知 提醒 notification', d: 'M6 9.5a6 6 0 0 1 12 0c0 4.6 1.8 5.8 1.8 5.8H4.2S6 14.1 6 9.5zM10 18.8a2.1 2.1 0 0 0 4 0' },
  { name: 'rss', category: 'comm', keywords: '订阅 rss feed 广播', d: 'M5 19h.01M5 12a7 7 0 0 1 7 7M5 5a14 14 0 0 1 14 14' },
  { name: 'cloud', category: 'comm', keywords: '云 云端 云服务', d: 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z' },
  { name: 'cloud-off', category: 'comm', keywords: '云断开 离线 云 关', d: 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10zM4 4l16 16' },
  { name: 'server', category: 'comm', keywords: '服务器 主机 机房', d: 'M4 4h16v6H4zm0 10h16v6H4zM7.5 7h.01M7.5 17h.01' },
  { name: 'share', category: 'comm', keywords: '分享 分发 节点 连接', d: 'M18 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1' },

  /* ---------- 天气自然 ---------- */
  { name: 'cloud-rain', category: 'weather', keywords: '下雨 雨天 降雨', d: 'M16 13v8M8 13v8M12 15v8M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25' },
  { name: 'cloud-snow', category: 'weather', keywords: '下雪 雪天 降雪', d: 'M20 17.58A5 5 0 0 0 18 8h-1.26A8 8 0 1 0 4 16.25M8 16h.01M8 20h.01M12 18h.01M12 22h.01M16 16h.01M16 20h.01' },
  { name: 'lightning', category: 'weather', keywords: '闪电 雷 电闪 电力 zap', d: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z' },
  { name: 'wind', category: 'weather', keywords: '风 大风 刮风', d: 'M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2' },
  { name: 'droplet', category: 'weather', keywords: '水滴 湿度 雨滴', d: 'M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z' },
  { name: 'flame', category: 'weather', keywords: '火焰 火 燃烧 热火', d: 'M12 3c1.5 3 5 4.5 5 8.5a5 5 0 0 1-10 0C7 8.5 10.5 6.5 12 3z' },
  { name: 'snowflake', category: 'weather', keywords: '雪花 结冰 冷', d: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9' },
  { name: 'umbrella', category: 'weather', keywords: '雨伞 遮阳 伞', d: 'M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9zM12 12v6.5a2 2 0 0 0 4 0' },
  { name: 'thermometer', category: 'weather', keywords: '温度计 气温 温度', d: 'M10 4a2 2 0 0 1 4 0v9.5a4.5 4.5 0 1 1-4 0zM12 10v7' },
  { name: 'leaf', category: 'weather', keywords: '叶子 环保 绿色 自然', d: 'M5 19C5 9.5 11.5 5 20 4.5c.4 8.5-3.6 15-13.6 14.5zM5 19c2.2-5.2 5.2-8.2 9-10' },
  { name: 'sunrise', category: 'weather', keywords: '日出 早晨 上升太阳', d: 'M3 18.5h18M6.5 15a5.5 5.5 0 0 1 11 0M12 8V3m0 0-2.5 2.5M12 3l2.5 2.5' },
  { name: 'sunset', category: 'weather', keywords: '日落 傍晚 下降太阳', d: 'M3 18.5h18M6.5 15a5.5 5.5 0 0 1 11 0M12 3v5m0 0-2.5-2.5m2.5 2.5 2.5-2.5' },

  /* ---------- 业务场景 ---------- */
  { name: 'cart', category: 'business', keywords: '购物车 车辆 下单', d: 'M3.5 5H6l2.2 10.5h9.8L20.5 8H7M9.5 20h.01M16.5 20h.01' },
  { name: 'credit-card', category: 'business', keywords: '银行卡 支付 卡片', d: 'M3 6h18v12H3zM3 10.5h18M6.5 14.5h4' },
  { name: 'wallet', category: 'business', keywords: '钱包 钱 财务', d: 'M4 7.5A1.5 1.5 0 0 1 5.5 6H18v1.5M4 7.5V18a1.5 1.5 0 0 0 1.5 1.5h14v-9h-3m-1 4.5h2' },
  { name: 'gift', category: 'business', keywords: '礼物 礼盒 奖品', d: 'M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20M12 7.5C10 7.5 7.5 7 7.5 5.25S10 3.5 12 7.5zm0 0c2 0 4.5-.75 4.5-2.25S14 3.5 12 7.5z' },
  { name: 'ticket', category: 'business', keywords: '票 券 门票 工单', d: 'M4 6.5h16V10a2 2 0 0 0 0 4v3.5H4V14a2 2 0 0 0 0-4V6.5zM14 7v10' },
  { name: 'truck', category: 'business', keywords: '卡车 物流 运输 配送', d: 'M2.5 6.5h11V16h-11zM13.5 9.5H18l2.5 3V16h-2M6.25 16a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 0 0-3.5 0zm9 0a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 0 0-3.5 0z' },
  { name: 'box', category: 'business', keywords: '箱子 包裹 库存 立体', d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' },
  { name: 'building', category: 'business', keywords: '大楼 写字楼 公司 建筑', d: 'M5 21V4h9v17M9.5 21v-4h4v4M14 9h5v12M8 8h.01M8 11.5h.01M11 8h.01M11 11.5h.01M16.5 13h.01M16.5 16.5h.01M3 21h18' },
  { name: 'hospital', category: 'business', keywords: '医院 医疗 医药箱 急救', d: 'M4 7.5h16V20H4zM9.5 7.5V4.5h5v3M12 10.5v5M9.5 13h5' },
  { name: 'factory', category: 'business', keywords: '工厂 厂房 制造 工业', d: 'M3 21V10l5.5 3.5V10l5.5 3.5V4h6.5v17H3zM7 17h.01M11 17h.01' },
  { name: 'coin-yen', category: 'business', keywords: '日元 人民币 金钱 货币 钱', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 7.5 12 12l3.5-4.5M12 12v5.5M9.2 13.5h5.6M9.2 15.5h5.6' },
  { name: 'briefcase', category: 'business', keywords: '公文包 工作 商务', d: 'M4 8h16v12H4zM9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8M4 13h16' },
  { name: 'calculator', category: 'business', keywords: '计算器 计算 财务', d: 'M5 4h14v16H5zM8 7.5h8M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01' },
  { name: 'calendar', category: 'business', keywords: '日历 日期 排期', d: 'M4 6h16v14H4zM8 3.5V8m8-4.5V8M4 10.5h16' },
  { name: 'book', category: 'business', keywords: '书 手册 文档 记录', d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z' },
  { name: 'clipboard', category: 'business', keywords: '剪贴板 报告 单据', d: 'M9 4.5h6v3H9zM9 4.5H7A1.5 1.5 0 0 0 5.5 6v13A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 17 4.5h-2M9 12h6m-6 4h4' },
  { name: 'award', category: 'business', keywords: '奖章 奖牌 荣誉 排名', d: 'M12 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM9 13.5 8 21l4-2.5L16 21l-1-7.5' },
  { name: 'target', category: 'business', keywords: '目标 靶心 瞄准 okr', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-5.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm0-2.5h.01' },
  { name: 'crown', category: 'business', keywords: '皇冠 冠军 第一 王', d: 'M4 8.5l4 3.5 4-6 4 6 4-3.5V17H4z' },
  { name: 'banknote', category: 'business', keywords: '钞票 现金 纸币 资金', d: 'M3.5 7h17v10h-17zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6.5 12h.01M17.5 12h.01' },
];

function buildLibrary(): IconMeta[] {
  const base: IconMeta[] = Object.entries(ICON_PATHS).flatMap(([name, d]) => {
    const spec = BASE_SPECS[name];
    if (!spec) return [];
    return [{ name, d, category: spec[0], keywords: spec[1] }];
  });
  const all = [...base, ...EXTRA_ICONS];
  // 稳定排序：仅按分类顺序归堆，分类内保持定义顺序
  return all.sort(
    (a, b) => (CATEGORY_ORDER.get(a.category) ?? 99) - (CATEGORY_ORDER.get(b.category) ?? 99),
  );
}

export const ICON_LIBRARY: ReadonlyArray<IconMeta> = buildLibrary();

const BY_NAME = new Map(ICON_LIBRARY.map((icon) => [icon.name, icon]));

/** 按名取图标；未收录返回 undefined（渲染层自行兜底） */
export function getIcon(name: string): IconMeta | undefined {
  return BY_NAME.get(name);
}

/** 关键词检索：命中 name / keywords / 分类中文名；query 为空时仅按分类过滤 */
export function searchIcons(query: string, category?: IconCategory | 'all'): IconMeta[] {
  const q = query.trim().toLowerCase();
  return ICON_LIBRARY.filter((icon) => {
    if (category && category !== 'all' && icon.category !== category) return false;
    if (!q) return true;
    const categoryLabel =
      ICON_CATEGORIES.find((c) => c.key === icon.category)?.label.toLowerCase() ?? '';
    return (
      icon.name.toLowerCase().includes(q) ||
      icon.keywords.toLowerCase().includes(q) ||
      categoryLabel.includes(q)
    );
  });
}

export interface BuildIconSvgOptions {
  /** 描边色；导出独立文件时建议传具体色值（currentColor 在纯文件里默认黑） */
  color?: string;
  /** 描边宽度，默认 2（24 网格下的标准线宽） */
  strokeWidth?: number;
  /** 导出文件的像素尺寸（width/height），默认 24 */
  size?: number;
}

/** 构建自包含标准 SVG 文本（可直接存为 .svg 文件或内联进 HTML） */
export function buildIconSvg(name: string, opts: BuildIconSvgOptions = {}): string {
  const icon = getIcon(name);
  if (!icon) return '';
  const color = opts.color ?? 'currentColor';
  const strokeWidth = opts.strokeWidth ?? 2;
  const size = opts.size ?? 24;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"` +
    ` viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}"` +
    ` stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${icon.d}"/></svg>`
  );
}

/** 全库导出 JSON 文本（下载图标库文件用；结构稳定，可供外部工具离线消费） */
export function exportLibraryJson(): string {
  return JSON.stringify(
    {
      app: 'BI',
      type: 'icon-library',
      version: 1,
      exportedAt: new Date().toISOString(),
      count: ICON_LIBRARY.length,
      categories: ICON_CATEGORIES,
      icons: ICON_LIBRARY.map((icon) => ({
        name: icon.name,
        category: icon.category,
        keywords: icon.keywords,
        d: icon.d,
      })),
    },
    null,
    2,
  );
}
