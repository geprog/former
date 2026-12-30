import type { ComputedRef, DeepReadonly } from 'vue';
import type { EditedNode, ValidationContext } from '~/types';
import { computed, readonly } from 'vue';
import { inject } from './injectProvide';

/**
 * What a component learns about the node it is rendered for (see `useFormNode`): the node, the path of its data and
 * the scopes of the data it is in, read-only, the components of the form and whether the node is shown.
 * The node whose props are edited is available with `useEditedNode` instead.
 */
export type FormNodeContext = DeepReadonly<Omit<ValidationContext, 'components' | 'editedNode'>> & Pick<ValidationContext, 'components'> & {
  // whether the node and all its parents are shown by their show if conditions, hidden nodes are still rendered in
  // build mode, but their data is removed, so they mustn't set it again (e.g. a calculated value)
  isShown: boolean;
};

/**
 * The node a component is rendered for, with the path of its data and the scopes of the data it is in
 * (e.g. the repeater item), or `undefined` outside of a form node.
 * It is read-only, as components change their data with their `modelValue` only, except for the components of the form.
 * Must be called in the `setup` of a component rendered by Former.
 */
export function useFormNode(): ComputedRef<FormNodeContext | undefined> {
  const nodeContext = inject('nodeContext', false);
  const isShown = inject('isShown', false);
  return computed(() => {
    if (!nodeContext?.value) {
      return undefined;
    }
    // the edited node is part of the context for validation functions only, components use `useEditedNode`
    const { editedNode: _editedNode, ...context } = nodeContext.value;
    return {
      ...readonly(context) as DeepReadonly<typeof context>,
      // the components aren't data, and a read-only view would change their type
      components: context.components,
      isShown: isShown?.value ?? true,
    };
  });
}

/**
 * The node whose props are edited, inside of the props form of the builder (see `FormNodeProps`),
 * with its parents and the whole schema, otherwise `undefined`.
 * It is read-only, as the props are changed by the props form only.
 * Must be called in the `setup` of a component.
 */
export function useEditedNode(): ComputedRef<DeepReadonly<EditedNode> | undefined> {
  const editedNode = inject('editedNode', false);
  return computed(() => (editedNode?.value
    ? readonly(editedNode.value) as DeepReadonly<EditedNode>
    : undefined));
}
