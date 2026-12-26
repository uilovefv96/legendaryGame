import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CourtStage } from './renderer/three/CourtStage';
import './styles/base.css';
import './styles/hud.css';
import './styles/modals.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(location.search).get('preview') === 'a01' ? <CourtStage /> : <App />}
  </StrictMode>
);
