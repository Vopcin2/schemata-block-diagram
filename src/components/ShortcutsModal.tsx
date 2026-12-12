import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

export interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  description: string;
}

interface ShortcutSection {
  title: string;
  items: ShortcutRow[];
}

const SHORTCUT_SECTIONS: ShortcutSection[] = [
  {
    title: 'Navigation',
    items: [
      { keys: ['V'], description: 'Select & move tool' },
      { keys: ['H'], description: 'Pan canvas tool' },
      { keys: ['Space', 'Drag'], description: 'Temporary pan' },
      { keys: ['Scroll'], description: 'Zoom or pan viewport' },
      { keys: ['F'], description: 'Fit diagram to view' },
    ],
  },
  {
    title: 'Editing',
    items: [
      { keys: ['Ctrl', 'Z'], description: 'Undo' },
      { keys: ['Ctrl', 'Shift', 'Z'], description: 'Redo' },
      { keys: ['Ctrl', 'C'], description: 'Copy selected items' },
      { keys: ['Ctrl', 'V'], description: 'Paste clipboard' },
      { keys: ['Ctrl', 'D'], description: 'Duplicate selection' },
      { keys: ['Ctrl', 'A'], description: 'Select all' },
      { keys: ['Del'], description: 'Delete selection' },
      { keys: ['Arrows'], description: 'Nudge (Shift: 2x, Alt: 1px)' },
    ],
  },
  {
    title: 'Connections',
    items: [
      { keys: ['Drag Port'], description: 'Connect to port or block' },
      { keys: ['Drop Empty'], description: 'Quick-add connected block' },
      { keys: ['Drag Bend'], description: 'Adjust orthogonal bend' },
      { keys: ['Esc'], description: 'Cancel draft / clear select' },
    ],
  },
  {
    title: 'View',
    items: [
      { keys: ['+'], description: 'Zoom in' },
      { keys: ['-'], description: 'Zoom out' },
      { keys: ['Ctrl', '0'], description: 'Reset zoom to 100%' },
      { keys: ['Ctrl', 'S'], description: 'Export diagram JSON' },
      { keys: ['?'], description: 'Toggle shortcuts' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Keyboard size={16} style={{ color: 'var(--accent)' }} />
            <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close shortcuts"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {SHORTCUT_SECTIONS.map((section) => (
            <div key={section.title} className="shortcut-group">
              <div className="inspector-section-title" style={{ marginBottom: 4 }}>
                {section.title}
              </div>
              {section.items.map((item) => (
                <div key={item.description} className="shortcut-row">
                  <span>{item.description}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    {item.keys.map((key, idx) => (
                      <React.Fragment key={`${key}-${idx}`}>
                        {idx > 0 && (
                          <span style={{ fontSize: '10px', color: 'var(--ink-muted)' }}>
                            +
                          </span>
                        )}
                        <kbd className="kbd">{key}</kbd>
                      </React.Fragment>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
