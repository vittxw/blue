import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { ErroApi } from './lib/api';
import './index.css';

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      // não insiste em erros de permissão/sessão; tenta de novo só falhas de conexão/servidor
      retry: (n, e) => n < 2 && !(e instanceof ErroApi && e.status >= 400 && e.status < 500),
      refetchOnWindowFocus: true,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
