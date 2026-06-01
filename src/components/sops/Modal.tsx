'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * Shared modal shell for the SOP admin forms.
 * - Backdrop click closes
 * - Escape closes
 * - Body scroll locked while open
 * - Centered, max-w-lg by default; overridable via `size`
 */
export function Modal({
  open, onClose, title, subtitle, size = 'lg', children, footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg' | 'xl' | '2xl';
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onEsc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onEsc);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const sizeClass =
    size === 'md'  ? 'max-w-md'  :
    size === 'lg'  ? 'max-w-lg'  :
    size === 'xl'  ? 'max-w-xl'  :
                     'max-w-2xl';

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={`relative w-full ${sizeClass} bg-[#0d0f12] border border-gray-800 rounded-xl shadow-2xl max-h-[90vh] flex flex-col`}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">{title}</h2>
            {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white p-1 rounded hover:bg-gray-800">
            <X size={16} />
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3 border-t border-gray-800 flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function FormField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs text-gray-300 mb-1.5 font-medium">{label}</div>
      {children}
      {hint && <div className="text-[11px] text-gray-500 mt-1">{hint}</div>}
    </label>
  );
}

export const inputCls =
  'w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500';
