import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { CourtStage } from './renderer/three/CourtStage';
import { WorldStreamStage } from './renderer/three/WorldStreamStage';
import './styles/base.css';
import './styles/hud.css';
import './styles/modals.css';

const params = new URLSearchParams(location.search);
const preview = params.get('preview');
// 独立地图编辑器与角色工作台仅在开发环境按需加载，生产构建时通过 import.meta.env.DEV 死代码消除彻底剔除。
const DevMapEditor =
  import.meta.env.DEV && params.get('editor') === 'map'
    ? lazy(() => import('./editor/MapEditorApp'))
    : null;
const DevWuxiaEditor =
  import.meta.env.DEV && params.get('editor') === 'wuxia-lab'
    ? lazy(() => import('./editor/WuxiaEditorApp').then(m => ({ default: m.WuxiaEditorApp })))
    : null;
const DevAssetLab =
  import.meta.env.DEV && preview === 'asset-lab'
    ? lazy(() => import('./renderer/three/AssetLab').then(m => ({ default: m.AssetLab })))
    : null;
const DevCandidateLab =
  import.meta.env.DEV && preview === 'candidate-lab'
    ? lazy(() => import('./renderer/three/CandidateLab').then(m => ({ default: m.CandidateLab })))
    : null;
const DevCharacterWorkbench =
  import.meta.env.DEV && (preview === 'character-workbench' || params.has('workbench'))
    ? lazy(() => import('./renderer/three/CharacterWorkbench').then(m => ({ default: m.CharacterWorkbench })))
    : null;
// 显式联机入口（?mode=online 或 ?ws=...）按需加载联机壳，根地址 / 与 ?preview=world 统一直达新版临川主城。
const OnlineClientApp =
  params.get('mode') === 'online' || params.has('ws')
    ? lazy(() => import('./App').then(m => ({ default: m.App })))
    : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {DevMapEditor ? (
      <Suspense fallback={null}>
        <DevMapEditor />
      </Suspense>
    ) : DevWuxiaEditor ? (
      <Suspense fallback={null}>
        <DevWuxiaEditor />
      </Suspense>
    ) : DevAssetLab ? (
      <Suspense fallback={null}>
        <DevAssetLab />
      </Suspense>
    ) : DevCandidateLab ? (
      <Suspense fallback={null}>
        <DevCandidateLab />
      </Suspense>
    ) : DevCharacterWorkbench ? (
      <Suspense fallback={null}>
        <DevCharacterWorkbench />
      </Suspense>
    ) : OnlineClientApp ? (
      <Suspense fallback={null}>
        <OnlineClientApp />
      </Suspense>
    ) : preview === 'a01' ? (
      <CourtStage />
    ) : (
      <WorldStreamStage />
    )}
  </StrictMode>
);
