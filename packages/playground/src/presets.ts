import type { FormComponents, FormulaPropsMap } from '@former-ui/former';
import type { MaybeRefOrGetter } from 'vue';
import { FormulaEditor } from '@former-ui/formula-editor';
import { useFormulaProps } from '@former-ui/formula/vue';
import { formulaProps, useFormComponents as useNuxtUiFormComponents } from '@former-ui/preset-nuxt-ui';
import { computed, toValue } from 'vue';
import { engine, playgroundSource } from './formula';
import { sampleFormComponents } from './sample';

export type PlaygroundPreset = {
  id: string;
  label: string;
  components: FormComponents;
  // the props of its components which may be formulas (e.g. `max`)
  formulaProps: FormulaPropsMap;
};

// presets the user can choose from in the playground; add new presets here
export function usePresets() {
  const nuxtUiFormComponents = useNuxtUiFormComponents();

  return computed<[PlaygroundPreset, ...PlaygroundPreset[]]>(() => [
    {
      id: 'sample',
      label: 'Sample components',
      components: sampleFormComponents,
      formulaProps: {},
    },
    {
      id: 'nuxt-ui',
      label: 'Nuxt UI preset',
      components: toValue(nuxtUiFormComponents),
      formulaProps,
    },
  ]);
}

/**
 * The components of the preset with a show if formula, the formula props of the preset and a calculation field.
 * Only called for the active preset, as `useFormulaProps` provides its components to the formula editors below.
 */
export function useFormulaComponents(preset: MaybeRefOrGetter<PlaygroundPreset>) {
  return useFormulaProps(() => toValue(preset).components, () => toValue(preset).formulaProps, {
    engine,
    sources: [playgroundSource],
    editor: { component: FormulaEditor },
    calculation: true,
  });
}
