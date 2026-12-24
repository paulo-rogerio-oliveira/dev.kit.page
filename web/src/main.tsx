import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { origemDaVisita } from './origem';
import { SessaoProvider } from './sessao';
import './estilo.css';

// A campanha e o site de referência são os da chegada: lidos antes de qualquer navegação.
origemDaVisita();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessaoProvider>
        <App />
      </SessaoProvider>
    </BrowserRouter>
  </StrictMode>,
);
