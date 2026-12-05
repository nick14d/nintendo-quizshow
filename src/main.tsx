import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '@fontsource/lilita-one/400.css';
import '@fontsource-variable/nunito';
import './styles/base.css';
import './styles/stage.css';
import './styles/pages.css';
import './styles/host.css';
import './styles/jeopardy.css';
import { ToastProvider } from './components/Toasts';
import { HomePage } from './pages/HomePage';
import { JoinPage } from './pages/JoinPage';
import { PlayPage } from './pages/PlayPage';
import { StreamPage } from './pages/StreamPage';
import { HostPage } from './pages/HostPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AdminPage } from './pages/AdminPage';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/join/:code" element={<JoinPage />} />
          <Route path="/play/:code" element={<PlayPage />} />
          <Route path="/stream/:code" element={<StreamPage />} />
          <Route path="/host/:code/*" element={<HostPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  </React.StrictMode>,
);
