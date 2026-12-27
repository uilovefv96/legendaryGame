import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CourtStage } from './renderer/three/CourtStage';
import './styles/base.css';
import './styles/hud.css';
import './styles/modals.css';

const root=createRoot(document.getElementById('root')!);
const preview=new URLSearchParams(location.search).get('preview');
if(import.meta.env.DEV && preview==='asset-lab') {
  void import('./renderer/three/AssetLab').then(({AssetLab})=>root.render(<StrictMode><AssetLab/></StrictMode>));
} else root.render(<StrictMode>{preview==='a01'?<CourtStage/>:<App/>}</StrictMode>);
