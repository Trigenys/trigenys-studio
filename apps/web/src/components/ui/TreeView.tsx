import { useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRightIcon } from "../icons";

export type TreeNode = {
  id: string;
  label: ReactNode;
  badge?: ReactNode;
  children?: readonly TreeNode[];
};

export function TreeView({
  ariaLabel,
  nodes,
  selectedId,
  defaultExpandedIds = [],
  onSelect,
}: {
  ariaLabel: string;
  nodes: readonly TreeNode[];
  selectedId?: string;
  defaultExpandedIds?: readonly string[];
  onSelect?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(defaultExpandedIds));

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onItemKey = (e: KeyboardEvent<HTMLButtonElement>, node: TreeNode) => {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    if (e.key === "ArrowRight" && hasChildren && !expanded.has(node.id)) {
      e.preventDefault();
      toggle(node.id);
    } else if (e.key === "ArrowLeft" && hasChildren && expanded.has(node.id)) {
      e.preventDefault();
      toggle(node.id);
    }
  };

  const renderNode = (node: TreeNode) => {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isExpanded = expanded.has(node.id);
    const isSelected = selectedId === node.id;

    return (
      <li key={node.id} role="none">
        <button
          type="button"
          role="treeitem"
          className="ds-tree-item"
          aria-expanded={hasChildren ? isExpanded : undefined}
          aria-selected={isSelected}
          onKeyDown={(e) => onItemKey(e, node)}
          onClick={() => {
            if (hasChildren) toggle(node.id);
            onSelect?.(node.id);
          }}
        >
          {hasChildren ? (
            <span style={{ display: "inline-flex", transform: isExpanded ? "rotate(90deg)" : undefined }}>
              <ChevronRightIcon />
            </span>
          ) : (
            <span style={{ width: 14 }} aria-hidden="true" />
          )}
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {node.label}
          </span>
          {node.badge !== undefined ? <span className="count">{node.badge}</span> : null}
        </button>
        {hasChildren && isExpanded ? (
          <ul className="ds-tree-group" role="group">
            {node.children!.map(renderNode)}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <ul className="ds-tree" role="tree" aria-label={ariaLabel}>
      {nodes.map(renderNode)}
    </ul>
  );
}
