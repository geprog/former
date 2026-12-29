<template>
  <slot :selected-node="selectedNode" :selected-node-path="selectedNodePath">
    <FormContent />
  </slot>
</template>

<script setup lang="ts">
import type { DataScope, FormComponents, FormData, InternalSchemaNode, Mode, SchemaNode, ShowIfPredicate, Texts } from '~/types';
import { cloneDeep, isEqual } from 'lodash';
import { computed, ref, toRef, watch } from 'vue';
import { provide } from '~/compositions/injectProvide';
import useSchema from '~/compositions/useSchema';
import { dataPathOfNode, generateFormId, getNodePath, toInternalSchema, toSchema } from '~/utils';
import FormContent from './FormContent.vue';

const props = withDefaults(defineProps<{
  components: FormComponents;
  showIf?: ShowIfPredicate;
  mode?: Mode;
  texts?: Partial<Texts>;
}>(), {
  mode: 'edit',
  texts: () => ({}),
});

const emit = defineEmits<{
  (e: 'valid', valid: boolean): void;
  (e: 'schemaValid', valid: boolean): void;
}>();

const schema = defineModel<SchemaNode[]>('schema', { required: true });
const internalSchema = ref<InternalSchemaNode[]>([]);
provide('schema', internalSchema);

const formId = ref(generateFormId());
provide('formId', formId);

const latestSchema = ref<SchemaNode[]>();
watch(schema, (value) => {
  if (!isEqual(latestSchema.value, value)) {
    internalSchema.value = toInternalSchema(value);
  }
}, { immediate: true });

watch(
  internalSchema,
  (value) => {
    const newSchema = toSchema(value);
    latestSchema.value = newSchema;
    schema.value = newSchema;
  },
  { deep: true },
);

const data = defineModel<FormData>('data', {
  default: () => ({}),
});
const wrappedData = ref<FormData>({});
watch(data, () => {
  if (!isEqual(data.value, wrappedData.value)) {
    wrappedData.value = cloneDeep(data.value);
  }
}, { immediate: true });

watch(wrappedData, () => {
  data.value = cloneDeep(wrappedData.value);
}, { deep: true });

provide('data', wrappedData);

provide('mode', toRef(props, 'mode'));
provide('components', toRef(props, 'components'));

provide('showIf', (node: SchemaNode, scopes: DataScope[]) => {
  if (!props.showIf) {
    return true;
  }
  return props.showIf(node, wrappedData.value, schema.value, {
    path: dataPathOfNode(node, scopes, props.components),
    scopes,
    components: props.components,
  });
});

// reset the scopes for nested forms (e.g. the props form of the selected node)
provide('dataScopes', computed(() => [
  { data: wrappedData.value, path: [] },
]));

const { isValid: isSchemaValid, propsValidity } = useSchema(internalSchema, toRef(props, 'components'));
provide('propsValidity', propsValidity);
watch(isSchemaValid, () => {
  emit('schemaValid', isSchemaValid.value);
}, { immediate: true });

const validityMap = ref<Record<string, boolean | undefined>>({});
provide('validityMap', validityMap);

const isValid = computed(() => {
  return Object.values(validityMap.value).every(
    validFlag => validFlag !== false,
  );
});

watch(
  isValid,
  () => {
    emit('valid', isValid.value);
  },
  { immediate: true },
);

const selectedNode = ref<InternalSchemaNode | undefined>(undefined);
provide('selectedNode', selectedNode);

// derived from the schema, so it follows when the selected node is moved
const selectedNodePath = computed(() => (selectedNode.value
  ? getNodePath(internalSchema.value, selectedNode.value._id) ?? []
  : []));
provide('selectedNodePath', selectedNodePath);

const texts = toRef(props, 'texts');
provide('texts', computed<Texts>(() => ({ dragHint: 'Here you can drag elements', invalidSchema: 'Invalid schema', ...texts.value })));
</script>
