import type { DecisionTreeNode, DecisionTreeSpec } from '@/lib/genui/catalog';
import { ChoiceTag, ChooseButton, ToneChip } from './parts';
import type { GenUIViewProps } from './types';

export default function DecisionTreeView({ spec, bindings, caps, dispatch }: GenUIViewProps<DecisionTreeSpec>) {
  // Validated nodes arrive breadth-first, so the root is first and parents precede children.
  const [root] = spec.nodes;
  const children = new Map<string, DecisionTreeNode[]>();
  for (const node of spec.nodes) {
    if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
  }

  const branch = (parentId: string, depth: number) => {
    const nodes = children.get(parentId);
    if (!nodes?.length) return null;
    return (
      <ul className="genui-tree__branch" role="list">
        {nodes.map((node) => (
          <li key={node.id} className="genui-tree__item">
            <div className="genui-tree__node" data-tone={node.tone}>
              <div className="genui-tree__meta">
                <span className="genui-tree__kind">{depth === 1 ? 'Option' : 'Possible consequence'}</span>
                <ToneChip tone={node.tone} />
                {node.choiceId && !caps.decide && <ChoiceTag choiceId={node.choiceId} bindings={bindings} />}
              </div>
              <p className="genui-tree__label">{node.label}</p>
              {node.detail && <p className="genui-tree__detail">{node.detail}</p>}
              {node.choiceId && caps.decide && (
                <div className="genui-block__actions">
                  <ChooseButton choiceId={node.choiceId} bindings={bindings} dispatch={dispatch} />
                </div>
              )}
            </div>
            {branch(node.id, depth + 1)}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="genui-tree">
      <div className="genui-tree__root" data-tone={root.tone}>
        <div className="genui-tree__meta">
          <span className="genui-tree__kind">Decision point</span>
          <ToneChip tone={root.tone} />
        </div>
        <p className="genui-tree__label">{root.label}</p>
        {root.detail && <p className="genui-tree__detail">{root.detail}</p>}
      </div>
      {branch(root.id, 1)}
    </div>
  );
}
