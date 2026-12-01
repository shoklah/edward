import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { retry } from './api.ts';
import { TooltipProvider } from './components/ui/tooltip.tsx';
import { startLens } from './lens/lens.ts';
import { applySystemTheme } from './lib/theme.ts';
import { router } from './router.tsx';
import './index.css';

applySystemTheme();
startLens();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
