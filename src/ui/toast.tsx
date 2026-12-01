import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const TOAST_MS = 2600;

const ToastContext = createContext<(msg: string) => void>(() => undefined);

/** Returns `flash(msg)`: shows the accent toast for about 2.5 s. */
export function useToast(): (msg: string) => void {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), TOAST_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={flash}>
      {children}
      <div role="status" aria-live="polite" className="toast-region">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </ToastContext.Provider>
  );
}
