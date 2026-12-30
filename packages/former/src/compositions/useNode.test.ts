import type { Ref } from 'vue';
import type { FormComponents, FormData, FormFieldType, InternalSchemaNode } from '~/types';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, inject, nextTick, provide, ref } from 'vue';
import { z } from 'zod';
import useNode from './useNode';

const StubLayout = defineComponent({ name: 'StubLayout', template: '<div class="stub-layout" />' });
const StubField = defineComponent({ name: 'StubField', template: '<div class="stub-field" />' });

const LAYOUT_TYPE = 'box';
const FIELD_TYPE = 'textField';
function defaultComponents(validation?: FormFieldType['validation']): FormComponents {
  return {
    [LAYOUT_TYPE]: {
      label: 'Box',
      propsSchema: [],
      component: StubLayout,
    },
    [FIELD_TYPE]: {
      label: 'Text field',
      propsSchema: [
        { type: 'text', name: '$name' },
      ],
      component: StubField,
      validation,
    },
  };
}

type MountUseNodeOptions = {
  node: Ref<InternalSchemaNode>;
  data?: Ref<FormData | unknown>;
  validityMap?: Ref<Record<string, boolean | undefined>>;
  components?: Ref<FormComponents>;
  validation?: FormFieldType['validation'];
  /** Omit key so `showIf` is not provided. Use `showIf: undefined` to call `provide('showIf', undefined)`. */
  showIf?: ((node: InternalSchemaNode) => boolean) | undefined;
  injectChildValidity?: Record<string, boolean | undefined>;
};

function mountUseNode(options: MountUseNodeOptions) {
  const data = options.data ?? ref<FormData>({});
  const validityMap = options.validityMap ?? ref<Record<string, boolean | undefined>>({});
  const components = options.components ?? ref(defaultComponents(options.validation));

  const ValidityInjector = defineComponent({
    name: 'ValidityInjector',
    setup() {
      const childMap = inject<Ref<Record<string, boolean | undefined>>>('validityMap');
      if (options.injectChildValidity && childMap) {
        Object.assign(childMap.value, options.injectChildValidity);
      }
      return () => null;
    },
  });

  let useNodeResult: ReturnType<typeof useNode> | undefined;

  const Harness = defineComponent({
    name: 'UseNodeHarness',
    components: { ValidityInjector },
    template: 'injectChildValidity' in options
      ? '<div><ValidityInjector /></div>'
      : '<div />',
    setup() {
      useNodeResult = useNode(options.node);
      return useNodeResult;
    },
  });

  const Parent = defineComponent({
    name: 'UseNodeParent',
    setup() {
      provide('data', data);
      provide('components', components);
      provide('validityMap', validityMap);
      if ('showIf' in options) {
        provide('showIf', options.showIf);
      }
      return () => h(Harness);
    },
  });

  const wrapper = mount(Parent);

  if (!useNodeResult) {
    throw new Error('useNodeResult is undefined');
  }

  return {
    ...useNodeResult,
    data,
    validityMap,
    unmount: () => wrapper.unmount(),
  };
}

describe('useNode', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('component and layout', () => {
    it('resolves component from components[node.type].component', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { component } = mountUseNode({ node });
      expect(component.value).toStrictEqual(StubField);
    });

    it('treats the node as layout when no propsSchema entry has name $name', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: LAYOUT_TYPE });
      const { isLayoutComponent } = mountUseNode({ node });
      expect(isLayoutComponent.value).toStrictEqual(true);
    });

    it('treats the node as a field when some propsSchema has name $name', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'x' });
      const { isLayoutComponent } = mountUseNode({ node });
      expect(isLayoutComponent.value).toStrictEqual(false);
    });
  });

  describe('modelValue (getter)', () => {
    it('for a layout node, returns the full form data object', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: LAYOUT_TYPE });
      const data = ref<FormData>({ a: 1, b: 2 });
      const { modelValue } = mountUseNode({ node, data });
      expect(modelValue.value).toEqual({ a: 1, b: 2 });
    });

    it('for a field node without name, returns undefined', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE });
      const data = ref<FormData>({ x: 1 });
      const { modelValue } = mountUseNode({ node, data });
      expect(modelValue.value).toBeUndefined();
    });

    it('when data is an array, returns the array as model value (non-field path)', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'items' });
      const data = ref([1, 2] as unknown as FormData);
      const { modelValue } = mountUseNode({ node, data });
      expect(modelValue.value).toEqual([1, 2]);
    });

    it('when data is a non-object (e.g. primitive), returns that value', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'n' });
      const data = ref(42 as unknown as FormData);
      const { modelValue } = mountUseNode({ node, data });
      expect(modelValue.value).toBe(42);
    });

    it('when data is a plain object, returns data[node.name]', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'email' });
      const data = ref<FormData>({ email: 'a@b.c', other: 1 });
      const { modelValue } = mountUseNode({ node, data });
      expect(modelValue.value).toBe('a@b.c');
    });
  });

  describe('hasDataKey', () => {
    it('is false when the key does not exist in the data', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'email' });
      const data = ref<FormData>({ other: 1 });
      const { hasDataKey } = mountUseNode({ node, data });
      expect(hasDataKey.value).toBe(false);
    });

    it('is true when the key exists, even with an undefined value', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'email' });
      const data = ref<FormData>({ email: undefined });
      const { hasDataKey } = mountUseNode({ node, data });
      expect(hasDataKey.value).toBe(true);
    });

    it('becomes true once the model value is set, even to undefined', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'email' });
      const data = ref<FormData>({});
      const { hasDataKey, modelValue } = mountUseNode({ node, data });
      modelValue.value = undefined;
      expect(hasDataKey.value).toBe(true);
    });

    it('is false for nodes without a name and for non-object data', () => {
      const unnamed = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE });
      expect(mountUseNode({
        node: unnamed,
        data: ref<FormData>({ x: 1 }),
      }).hasDataKey.value).toBe(false);

      const named = ref<InternalSchemaNode>({ _id: 'n2', type: FIELD_TYPE, name: 'length' });
      expect(mountUseNode({
        node: named,
        data: ref([1, 2]),
      }).hasDataKey.value).toBe(false);
    });
  });

  describe('modelValue (setter)', () => {
    it('stores undefined as null so the key survives JSON serialization', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'email' });
      const data = ref<FormData>({ email: 'a@b.c' });
      const { modelValue } = mountUseNode({ node, data });
      modelValue.value = undefined;
      expect(data.value).toStrictEqual({ email: null });
      expect(JSON.parse(JSON.stringify(data.value))).toStrictEqual({ email: null });
    });

    it('for a layout node, replaces the full data ref', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: LAYOUT_TYPE });
      const data = ref<FormData>({ a: 1 });
      const { modelValue, data: dataRef } = mountUseNode({ node, data });
      const next = { b: 2 };
      modelValue.value = next;
      expect(dataRef.value).toStrictEqual(next);
    });

    it('for a field without name, does not mutate data', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE });
      const data = ref<FormData>({ x: 1 });
      const snapshot = { ...data.value };
      const { modelValue } = mountUseNode({ node, data });
      modelValue.value = 'ignored';
      expect(data.value).toEqual(snapshot);
    });

    it('when data is null, a layout node can replace the root value via modelValue', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: LAYOUT_TYPE });
      const data = ref(null as unknown as FormData);
      const { modelValue, data: dataRef } = mountUseNode({ node, data: data as Ref<FormData> });
      modelValue.value = { x: 1 };
      expect(dataRef.value).toEqual({ x: 1 });
    });

    it('when data is null (e.g. a cleared group) for a named field, initializes an object and sets the field', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'f' });
      const data = ref(null as unknown as FormData);
      const { modelValue } = mountUseNode({ node, data: data as Ref<FormData> });
      expect(modelValue.value).toBeNull();
      modelValue.value = 'x';
      expect(data.value).toStrictEqual({ f: 'x' });
    });

    it('when data is undefined, initializes an object and sets the field', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'f' });
      const data = ref(undefined as FormData | undefined);
      const { modelValue, data: dataRef } = mountUseNode({ node, data: data as Ref<FormData> });
      modelValue.value = 'v';
      expect(dataRef.value).toEqual({ f: 'v' });
    });

    it('when data is an object, sets data[node.name]', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'f' });
      const data = ref<FormData>({ f: 'old', g: 1 });
      const { modelValue } = mountUseNode({ node, data });
      modelValue.value = 'new';
      expect(data.value.f).toBe('new');
      expect(data.value.g).toBe(1);
    });

    it('when data is an array, does not assign by field name (current no-op behavior)', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'f' });
      const data = ref([1, 2] as unknown as FormData);
      const { modelValue } = mountUseNode({ node, data });
      modelValue.value = 99;
      expect(data.value).toEqual([1, 2]);
    });

    it('when data is anything else (e.g. a symbol), do nothing', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'f' });
      const data = ref(Symbol('data') as unknown as FormData);
      const initialValue = data.value;
      const { modelValue } = mountUseNode({ node, data });
      modelValue.value = 'new';
      expect(data.value).toBe(initialValue);
    });
  });

  describe('error', () => {
    it('is undefined without a validation of the component', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { error } = mountUseNode({ node });
      expect(error.value).toBeUndefined();
    });

    it('is undefined when the data passes the schema of the component', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { error } = mountUseNode({
        node,
        data: ref({ a: 'x' }),
        validation: () => z.string(),
      });
      expect(error.value).toBeUndefined();
    });

    it('is the message of the first issue of the schema of the component', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { error } = mountUseNode({
        node,
        data: ref({ a: '' }),
        validation: () => z.string().min(1, 'bad'),
      });
      expect(error.value).toBe('bad');
    });

    it('passes the props and the context of the node to the validation', () => {
      const node = ref<InternalSchemaNode>({
        _id: 'n1',
        type: FIELD_TYPE,
        name: 'a',
        props: { min: 1 },
      });
      const data = ref({ a: 'x' });
      const validation = vi.fn(() => undefined);
      mountUseNode({ node, data, validation });
      expect(validation).toHaveBeenCalledWith({ min: 1 }, {
        node: node.value,
        path: ['a'],
        scopes: [
          { data: data.value, path: [] },
        ],
        components: expect.objectContaining({
          [FIELD_TYPE]: expect.objectContaining({ validation }),
        }),
      });
    });

    it('updates when the data changes', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const data = ref<FormData>({ a: '' });
      const { error } = mountUseNode({
        node,
        data,
        validation: () => z.string().min(1, 'bad'),
      });
      expect(error.value).toBe('bad');
      data.value.a = 'x';
      expect(error.value).toBeUndefined();
    });
  });

  describe('isShown', () => {
    it('is true when showIf is not provided', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { isShown } = mountUseNode({ node });
      expect(isShown.value).toBe(true);
    });

    it('is true when showIf is provided but the injected predicate is undefined', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { isShown } = mountUseNode({ node, showIf: undefined });
      expect(isShown.value).toBe(true);
    });

    it('uses showIf(node, scopes) when a predicate is provided', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const showIf = vi.fn(() => false);
      const { isShown } = mountUseNode({ node, showIf });
      expect(isShown.value).toBe(false);
      expect(showIf).toHaveBeenCalledWith(node.value, expect.any(Array));
    });
  });

  describe('isValid and validityMap', () => {
    it('is invalid when the field error is set', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { isValid } = mountUseNode({
        node,
        validation: () => z.string('err'),
      });
      expect(isValid.value).toBe(false);
    });

    it('is invalid when any child entry in the nested validityMap is false', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { isValid } = mountUseNode({
        node,
        injectChildValidity: { child: false },
      });
      expect(isValid.value).toBe(false);
    });

    it('is valid when shown, no error, and all children are valid or undefined', () => {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const { isValid } = mountUseNode({
        node,
        injectChildValidity: { child: true, other: undefined },
      });
      expect(isValid.value).toBe(true);
    });

    it('mirrors the current isValid to the parent validityMap for this node _id (immediate watch)', () => {
      const node = ref<InternalSchemaNode>({ _id: 'nid', type: FIELD_TYPE, name: 'a' });
      const { isValid, validityMap } = mountUseNode({ node });
      expect(validityMap.value.nid).toBe(isValid.value);
    });

    it('removes _id from the parent validityMap when unmounted', () => {
      const node = ref<InternalSchemaNode>({ _id: 'gone', type: FIELD_TYPE, name: 'a' });
      const { validityMap, unmount } = mountUseNode({
        node,
        validation: () => z.string('err'),
      });
      expect(validityMap.value.gone).toBe(false);

      unmount();
      expect(validityMap.value).not.toHaveProperty('gone');
    });

    it('keeps the validity of a node mounted at another place of the same parent when its old instance is unmounted', () => {
      const validityMap = ref<Record<string, boolean | undefined>>({});
      const validation = () => z.string('err');
      const old = mountUseNode({
        node: ref<InternalSchemaNode>({ _id: 'moved', type: FIELD_TYPE, name: 'a' }),
        validityMap,
        validation,
      });
      mountUseNode({
        node: ref<InternalSchemaNode>({ _id: 'moved', type: FIELD_TYPE, name: 'a' }),
        validityMap,
        validation,
      });

      old.unmount();
      expect(validityMap.value.moved).toBe(false);
    });
  });

  describe('when visibility toggles (isShown watch)', () => {
    it('clears the node data via unsetDataOfNode when isShown becomes false', async () => {
      const visible = ref(true);
      const showIf = () => visible.value;
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'email' });
      const data = ref<FormData>({ email: 'keep@x.y', other: 2 });
      mountUseNode({ node, data, showIf });

      visible.value = false;
      await nextTick();
      expect(data.value.email).toBeUndefined();
      expect(data.value.other).toBe(2);
    });

    it('removes _id from validityMap when isShown becomes false', async () => {
      const visible = ref(true);
      const showIf = () => visible.value;
      const node = ref<InternalSchemaNode>({ _id: 'rm', type: FIELD_TYPE, name: 'a' });
      const data = ref<FormData>({ a: 1 });
      const validityMap = ref<Record<string, boolean | undefined>>({ rm: true });
      mountUseNode({ node, data, validityMap, showIf });

      visible.value = false;
      await nextTick();
      expect(validityMap.value.rm).toBeUndefined();
    });

    it('sets validityMap[_id] to isValid when isShown becomes true', async () => {
      const visible = ref(true);
      const showIf = () => visible.value;
      const node = ref<InternalSchemaNode>({ _id: 'add', type: FIELD_TYPE, name: 'a' });
      const data = ref<FormData>({ a: 1 });
      const validityMap = ref<Record<string, boolean | undefined>>({});
      mountUseNode({ node, data, validityMap, showIf });

      await nextTick();
      expect(validityMap.value.add).toBe(true);

      visible.value = false;
      await nextTick();
      expect(validityMap.value.add).toBeUndefined();

      visible.value = true;
      await nextTick();
      expect(validityMap.value.add).toBe(true);
    });
  });

  describe('missing injection (errors)', () => {
    function mountBrokenParent(provideKeys: Array<'data' | 'components' | 'validityMap'>) {
      const node = ref<InternalSchemaNode>({ _id: 'n1', type: FIELD_TYPE, name: 'a' });
      const data = ref<FormData>({});
      const validityMap = ref<Record<string, boolean | undefined>>({});
      const components = defaultComponents();

      const Harness = defineComponent({
        name: 'UseNodeHarness',
        template: '<div />',
        setup() {
          return useNode(node);
        },
      });

      const Parent = defineComponent({
        name: 'BrokenParent',
        setup() {
          if (provideKeys.includes('data')) {
            provide('data', data);
          }
          if (provideKeys.includes('components')) {
            provide('components', components);
          }
          if (provideKeys.includes('validityMap')) {
            provide('validityMap', validityMap);
          }
          return () => h(Harness);
        },
      });

      return mount(Parent);
    }

    it('throws when data is not provided (required inject)', () => {
      expect(() =>
        mountBrokenParent(['components', 'validityMap']),
      ).toThrow('Please provide a value for data');
    });

    it('throws when components is not provided', () => {
      expect(() =>
        mountBrokenParent(['data', 'validityMap']),
      ).toThrow('Please provide a value for components');
    });

    it('throws when validityMap is not provided', () => {
      expect(() =>
        mountBrokenParent(['data', 'components']),
      ).toThrow('Please provide a value for validityMap');
    });
  });
});
