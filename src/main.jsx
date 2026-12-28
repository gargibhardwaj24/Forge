import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { CloudProvider } from './cloud.jsx';
import { GitHubProvider } from './github.jsx';
import './index.css';
import { StoreProvider } from './store.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <StoreProvider>
      <CloudProvider>
        <GitHubProvider>
          <App />
        </GitHubProvider>
      </CloudProvider>
    </StoreProvider>
  </StrictMode>,
);
