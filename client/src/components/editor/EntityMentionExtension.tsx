import React, { useState } from 'react';
import {
  mergeAttributes,
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { EntityType } from '../../types/workspace';
import { ENTITY_META, EntityIcon } from './MentionText';
import { EntityHoverPreview } from './EntityHoverPreview';

export interface EntityMentionOptions {
  onSelectEntity?: (type: EntityType, id: string) => void;
}

const EntityMentionChipView: React.FC<NodeViewProps> = ({ node, extension }) => {
  const { getEntityName } = useWorkspace();
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null);
  const entityType = (node.attrs.entityType || 'item') as EntityType;
  const entityId = String(node.attrs.entityId || '');
  const meta = ENTITY_META[entityType] || ENTITY_META.item;
  const name = getEntityName(entityType, entityId);
  const onSelectEntity = (extension.options as EntityMentionOptions).onSelectEntity;

  return (
    <NodeViewWrapper as="span" className="inline">
      <button
        type="button"
        contentEditable={false}
        onMouseEnter={(e) => setHoverRect(e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHoverRect(null)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setHoverRect(null);
          onSelectEntity?.(entityType, entityId);
        }}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded text-[0.85em] font-medium border ${meta.bg} ${meta.text} ${meta.border} hover:brightness-95 cursor-pointer align-baseline select-none`}
      >
        <EntityIcon type={entityType} className="w-3 h-3 shrink-0" />
        <span>{name}</span>
      </button>
      <EntityHoverPreview type={entityType} id={entityId} anchorRect={hoverRect} />
    </NodeViewWrapper>
  );
};

export const EntityMentionExtension = Node.create<EntityMentionOptions>({
  name: 'entityMention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return {
      onSelectEntity: undefined,
    };
  },

  addAttributes() {
    return {
      entityType: {
        default: 'item',
        parseHTML: (element) => element.getAttribute('data-entity-type') || 'item',
        renderHTML: (attributes) => ({ 'data-entity-type': attributes.entityType }),
      },
      entityId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-entity-id') || '',
        renderHTML: (attributes) => ({ 'data-entity-id': attributes.entityId }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-entity-mention]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes({ 'data-entity-mention': 'true' }, HTMLAttributes),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EntityMentionChipView);
  },
});
