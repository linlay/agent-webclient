import React, { Fragment, useContext, useId, useRef, useState } from "react";
import { SidebarTouchContext } from "./SidebarTouchContext";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import styles from "./SidebarSortableList.module.css";

export type SidebarDragProps = React.HTMLAttributes<HTMLElement>;

/** Bind to the existing row (project headers only), without adding a handle. */
export function SidebarSortableList<T>({ items, getId, onMove, renderItem }: {
  items: T[];
  getId: (item: T) => string;
  onMove: (ids: string[], active: string, target: string, after: boolean) => void;
  renderItem: (item: T, drag: SidebarDragProps) => React.ReactNode;
}) {
  const touchSorting = useContext(SidebarTouchContext);
  const listId = useId();
  const { t } = useI18n();
  const active = useRef<string | null>(null);
  const suppressClick = useRef(false);
  const blockedDrag = useRef(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [target, setTarget] = useState<{ id: string; after: boolean } | null>(null);
  const clear = () => { active.current = null; setDragging(null); setTarget(null); };
  // Capture only the grip, so swiping the row itself still scrolls the drawer.
  function touchTarget(event: React.PointerEvent) {
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const row = hit?.closest<HTMLElement>("[data-sidebar-sort-list]");
    const id = row?.dataset.sidebarSortId;
    if (!row || row.dataset.sidebarSortList !== listId || !id || active.current === id) return null;
    const rect = row.getBoundingClientRect();
    return { id, after: event.clientY > rect.top + rect.height / 2 };
  }
  return <>{items.map(item => {
    const id = getId(item);
    const row = renderItem(item, {
      draggable: true,
      className: [styles.row, dragging === id ? styles.dragging : "", target?.id === id ? target.after ? styles.after : styles.before : ""].filter(Boolean).join(" "),
      onPointerDownCapture: event => {
        suppressClick.current = false;
        blockedDrag.current = Boolean((event.target as HTMLElement).closest('[aria-haspopup="menu"], .ui-btn, input, select, textarea'));
      },
      onClickCapture: event => {
        if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; }
      },
      onDragStart: event => {
        // More/new-chat controls remain clickable and cannot initiate a row drag.
        if (blockedDrag.current || (event.target as HTMLElement).closest('[aria-haspopup="menu"], .ui-btn, input, select, textarea')) {
          event.preventDefault(); return;
        }
        event.stopPropagation();
        active.current = id;
        suppressClick.current = true;
        setDragging(id);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-agent-sidebar-row", id);
        event.dataTransfer.setDragImage(event.currentTarget, 20, 16);
      },
      onDragOver: event => {
        if (!active.current || active.current === id) return;
        event.preventDefault(); event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        const rect = event.currentTarget.getBoundingClientRect();
        setTarget({ id, after: event.clientY > rect.top + rect.height / 2 });
      },
      onDragLeave: event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null);
      },
      onDrop: event => {
        if (!active.current) return;
        event.preventDefault(); event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        onMove(items.map(getId), active.current, id, event.clientY > rect.top + rect.height / 2);
        clear();
      },
      onDragEnd: event => { event.stopPropagation(); clear(); },
      onKeyDownCapture: event => {
        suppressClick.current = false;
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
        const index = items.findIndex(entry => getId(entry) === id);
        const next = items[index + (event.key === "ArrowDown" ? 1 : -1)];
        event.preventDefault(); event.stopPropagation();
        if (next) onMove(items.map(getId), id, getId(next), event.key === "ArrowDown");
      },
    });
    return <Fragment key={id}>{touchSorting ? <div className={styles.touchRow}
      data-sidebar-sort-list={listId} data-sidebar-sort-id={id}>
      <div className={styles.touchContent}>{row}</div>
      <span className={styles.touchGrip} title={t("mobile.dragToReorder")}
        onPointerDown={event => {
          if (event.button !== 0 || active.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          active.current = id;
          setDragging(id);
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) setTarget(touchTarget(event));
        }}
        onPointerUp={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId) || active.current !== id) return;
          const drop = touchTarget(event);
          clear();
          if (drop) onMove(items.map(getId), id, drop.id, drop.after);
        }}
        onLostPointerCapture={clear}
        onPointerCancel={clear}>
        <MaterialIcon name="subject" />
      </span>
    </div> : row}</Fragment>;
  })}</>;
}
