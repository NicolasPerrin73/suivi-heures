import React from 'react';
import { createRoot } from 'react-dom/client';
import { AccountAccess } from './AccountAccess';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AccountAccess />
  </React.StrictMode>,
);
