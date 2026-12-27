import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* 演示站经 @ 别名直引库样式源码；库消费者则 import 'chestnut/styles.css'（dist 产物） */
import '@/styles/index.css';
import './styles.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
