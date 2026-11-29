import * as React from 'react';
import { useCardContextMenu } from './CardContextMenu';

export function TaskContextMenu({
  title,
  enabled = true,
  onConvert,
  onDelete,
  children,
}: {
  title: string;
  enabled?: boolean;
  onConvert: () => void;
  onDelete?: () => void;
  children: React.ReactNode;
}) {
  const { handlers, contextMenu } = useCardContextMenu({ title, enabled, onConvert, onDeleteTask: onDelete });
  return (
    <div
      {...handlers}
      tabIndex={enabled ? 0 : undefined}
      style={{ display: 'flex', alignItems: 'start', width: '100%', minWidth: 0 }}
    >
      {children}
      {contextMenu}
    </div>
  );
}
