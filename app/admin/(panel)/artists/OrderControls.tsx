'use client';

import { Icon } from '../../_ui/Icon';
import type { SortableItemControls } from '../../_ui/SortableList';

/** Drag handle + up/down buttons shared by the sortable list modules (same markup as the AI works list). */
export function OrderControls({ name, c }: { name: string; c: SortableItemControls }) {
  const label = name || 'Öğe';
  return (
    <div className="a-ordercontrols">
      <button type="button" className="a-iconbtn a-tile__handle" aria-label={`${label}: sürükleyerek sırala`} {...c.handleProps}>
        <Icon name="drag" size={16} />
      </button>
      <button type="button" className="a-iconbtn" aria-label={`${label}: yukarı taşı`} disabled={!c.moveUp} onClick={c.moveUp}>
        <Icon name="up" size={16} />
      </button>
      <button type="button" className="a-iconbtn" aria-label={`${label}: aşağı taşı`} disabled={!c.moveDown} onClick={c.moveDown}>
        <Icon name="down" size={16} />
      </button>
    </div>
  );
}
