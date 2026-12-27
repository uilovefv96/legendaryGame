import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CourtStage } from './renderer/three/CourtStage';
import './styles/base.css';
import './styles/hud.css';
import './styles/modals.css';

const params = new URLSearchParams(location.search);
// 独立地图编辑器仅在开发环境按需加载，生产构建时通过 import.meta.env.DEV 死代码消除彻底剔除。
const DevMapEditor =
  import.meta.env.DEV && params.get('editor') === 'map'
    ? lazy(() => import('./editor/MapEditorApp'))
    : null;
const WorldStreamPreview =
  params.get('preview') === 'world' ? lazy(() => import('./renderer/three/WorldStreamStage')) : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {DevMapEditor ? (
      <Suspense fallback={null}>
        <DevMapEditor />
      </Suspense>
    ) : WorldStreamPreview ? (
      <Suspense fallback={null}>
        <WorldStreamPreview />
      </Suspense>
    ) : params.get('preview') === 'a01' ? (
      <CourtStage />
    ) : (
      <App />
    )}
  </StrictMode>
);
