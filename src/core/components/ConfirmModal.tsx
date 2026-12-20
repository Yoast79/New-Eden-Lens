import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { ModalShell } from './ModalShell';

export type ConfirmModalVariant = 'danger' | 'warning' | 'accent';

interface ConfirmModalProps {
  open: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  variant?: ConfirmModalVariant;
  zIndexClass?: string;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

const VARIANT_STYLES: Record<
  ConfirmModalVariant,
  { titleCls: string; btnCls: string }
> = {
  danger: {
    titleCls: 'text-eve-danger',
    btnCls: 'border-eve-danger/60 bg-eve-danger/15 text-eve-danger hover:bg-eve-danger/25'
  },
  warning: {
    titleCls: 'text-eve-warning',
    btnCls: 'border-eve-warning/60 bg-eve-warning/15 text-eve-warning hover:bg-eve-warning/25'
  },
  accent: {
    titleCls: 'text-eve-accent',
    btnCls: 'border-eve-accent/60 bg-eve-accent-muted text-eve-accent hover:bg-eve-accent/25'
  }
};

export function ConfirmModal({
  open,
  title = 'Confirm Delete',
  message = 'Are you sure? This is irreversible!',
  confirmLabel = 'Delete',
  variant = 'danger',
  zIndexClass = 'z-[110]',
  onConfirm,
  onCancel,
  children
}: ConfirmModalProps) {
  const styles = VARIANT_STYLES[variant];
  const Icon = variant === 'accent' ? Info : AlertTriangle;

  return (
    <ModalShell
      open={open}
      onClose={onCancel}
      title={title}
      icon={<Icon className="h-4 w-4" />}
      titleClassName={styles.titleCls}
      maxWidthClass="max-w-sm"
      bodyClassName="space-y-3 p-4"
      zIndexClass={zIndexClass}
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`border px-3 py-1 text-xs font-semibold ${styles.btnCls}`}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-xs leading-relaxed text-eve-text">{message}</p>
      {children}
    </ModalShell>
  );
}
