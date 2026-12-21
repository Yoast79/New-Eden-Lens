import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const escapeStack: Array<{ id: symbol; onEscape: () => void }> = [];

function handleGlobalModalKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && dispatchTopModalEscape()) {
    e.stopPropagation();
  }
}

export function dispatchTopModalEscape(): boolean {
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return false;
  top.onEscape();
  return true;
}

export function registerModalEscape(onEscape: () => void): () => void {
  const id = Symbol('modal-escape');
  const shouldAttach = escapeStack.length === 0 && typeof window !== 'undefined';
  escapeStack.push({ id, onEscape });
  if (shouldAttach) {
    window.addEventListener('keydown', handleGlobalModalKeyDown);
  }
  return () => {
    const idx = escapeStack.findIndex((entry) => entry.id === id);
    if (idx !== -1) {
      escapeStack.splice(idx, 1);
    }
    if (escapeStack.length === 0 && typeof window !== 'undefined') {
      window.removeEventListener('keydown', handleGlobalModalKeyDown);
    }
  };
}

export function useModalEscape(active: boolean, onEscape: () => void) {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    return registerModalEscape(() => onEscapeRef.current());
  }, [active]);
}

interface ModalShellProps {
  open?: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  icon?: React.ReactNode;
  headerRight?: React.ReactNode;
  titleClassName?: string;
  maxWidthClass?: string;
  panelClassName?: string;
  bodyClassName?: string;
  zIndexClass?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared accessible Photon modal frame with Escape key, backdrop click-outside, and standard header/footer layout.
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  open = true,
  onClose,
  title,
  icon,
  headerRight,
  titleClassName = 'text-eve-text',
  maxWidthClass = 'max-w-md',
  panelClassName = '',
  bodyClassName = 'p-4',
  zIndexClass = 'z-50',
  closeOnBackdrop = true,
  closeOnEscape = true,
  footer,
  children
}) => {
  useModalEscape(open && closeOnEscape, onClose);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/75 p-4`}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`photon-panel flex max-h-[90vh] w-full flex-col shadow-2xl ${maxWidthClass} ${panelClassName}`}
      >
        {title !== undefined && (
          <div className="photon-header flex shrink-0 items-center justify-between gap-2 px-4 py-2.5">
            <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${titleClassName}`}>
              {icon}
              <span>{title}</span>
            </div>
            <div className="flex items-center gap-2">
              {headerRight}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClassName}`}>{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-eve-border px-4 py-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
