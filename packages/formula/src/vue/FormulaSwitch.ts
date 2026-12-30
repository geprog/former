import type { FieldData, FormData, SchemaNode } from '@former-ui/former';
import type { PropType } from 'vue';
import { FormRenderer } from '@former-ui/former';
import { computed, defineComponent, h } from 'vue';

/**
 * Whether the props `data` use the formula of a prop: its key is there, even without a formula yet (`null`, like a
 * cleared field), as switching to the formula removes the fixed value and adds the formula, and switching back the other way.
 */
function usesFormula(data: unknown, formulaProp: unknown): boolean {
  return typeof formulaProp === 'string' && data !== null && typeof data === 'object' && !Array.isArray(data)
    && formulaProp in data;
}

/**
 * The children of a switch (see `FormulaSwitch`) whose field is shown for the props `data`, so that the shown field
 * is the one validated.
 */
export function shownChildrenOfSwitch(node: SchemaNode, data?: FieldData | FormData): SchemaNode[] {
  const children = (node.children ?? {}) as Record<string, SchemaNode[] | undefined>;
  return (usesFormula(data, node.props?.formulaProp)
    ? children.formula
    : children.value) ?? [];
}

/**
 * Shows either the field of a prop (its child in the category `value`) or the field of its formula (in `formula`),
 * with a button to switch between them, which removes the other one, so that only one of them is set.
 * It is a layout component, so its model value is the props of the node.
 */
export const FormulaSwitch = defineComponent({
  name: 'FormulaSwitch',
  inheritAttrs: false,
  props: {
    modelValue: { type: Object as PropType<FormData | null>, default: undefined },
    // the names of the prop and of its formula, e.g. `max` and `maxFormula`
    prop: { type: String, required: true },
    formulaProp: { type: String, required: true },
    // the texts of the button
    useFormula: { type: String, default: 'Use formula' },
    useValue: { type: String, default: 'Use fixed value' },
    mode: { type: String, default: undefined },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    // follows the data only, so that it is shown like it is validated (see `shownChildrenOfSwitch`)
    const isFormula = computed(() => usesFormula(props.modelValue, props.formulaProp));

    function toggle() {
      const next: Record<string, unknown> = {
        ...props.modelValue,
      };
      if (isFormula.value) {
        delete next[props.formulaProp];
      }
      else {
        delete next[props.prop];
        next[props.formulaProp] = null;
      }
      emit('update:modelValue', next);
    }

    // a glyph as icon, so that no icon library is needed: `fx` to switch to the formula, `123` back to the fixed value
    const icon = (text: string) => h('svg', {
      'viewBox': '0 0 24 24',
      'aria-hidden': 'true',
      'class': 'size-[18px]',
    }, [
      h('text', {
        'x': 12,
        'y': text.length > 2
          ? 16
          : 17.5,
        'text-anchor': 'middle',
        'font-size': text.length > 2
          ? 11
          : 17,
        'font-family': 'ui-serif, Georgia, serif',
        'font-style': text === 'fx'
          ? 'italic'
          : 'normal',
        'fill': 'currentColor',
      }, text),
    ]);

    const toggleButton = () => {
      const label = isFormula.value
        ? props.useValue
        : props.useFormula;
      return h('button', {
        'type': 'button',
        'title': label,
        'aria-label': label,
        'aria-pressed': isFormula.value,
        'data-formula-switch-toggle': '',
        'onClick': toggle,
        // in the label row of the field, at its right end, so that the label and the input stay aligned with other fields,
        // bordered with the `primary` color of the Tailwind theme of the app (e.g. the one of nuxt ui)
        'class': 'absolute top-0 right-0 flex h-5 w-7 cursor-pointer items-center justify-center rounded border border-primary bg-transparent p-0 text-inherit',
      }, [
        icon(isFormula.value
          ? '123'
          : 'fx'),
      ]);
    };

    return () => h('div', {
      'class': 'relative w-full',
      'data-formula-switch': isFormula.value
        ? 'formula'
        : 'value',
    }, [
      h(FormRenderer, {
        category: isFormula.value
          ? 'formula'
          : 'value',
      }),
      props.mode === 'read'
        ? null
        : toggleButton(),
    ]);
  },
});
