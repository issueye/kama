/**
 * 应用入口。
 *
 * 样式引入顺序有讲究：tokens.css 必须在 index.css 之前，
 * 后者在 @layer base 里引用前者定义的变量；index.html 的内联脚本已经先按
 * localStorage 给 <html> 打好 brand/mode 属性，所以首帧即最终配色（DOC-05 §14.2）。
 *
 * 令牌存储键必须与既有部署一致（bi.token）：换键会让所有已登录浏览器掉线。
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { setCollapseStorageKey, setTokenStorageKey } from '@aluka/admin-web';
import './i18n';
import './styles/tokens.css';
import './styles/index.css';
import App from './App';

setTokenStorageKey('bi.token');
setCollapseStorageKey('bi.sidebar.collapsed');

const container = document.getElementById('root');
if (!container) throw new Error('#root 缺失：index.html 与入口不匹配');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
