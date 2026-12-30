# 👩🏾‍🌾 Former

Former is a headless library for building and handling forms for Vue using an UI. The available components must be configured externally so that it is highly customizable per use case.

It includes further headless features like:

- conditional showing elements
- validation

## Playground

Create and test your own form at the [playground](https://geprog.github.io/former).

## Installation

```bash
pnpm add @former-ui/former
```

```bash
npm install @former-ui/former
```

```bash
yarn add @former-ui/former
```

## Tailwind CSS Configuration

Former UI uses Tailwind CSS for styling. The library's build **excludes** Tailwind's base reset styles (preflight) to avoid conflicts with your app's own CSS reset.

### Option 1: Import the library's CSS file (Recommended)

Import the pre-built CSS file in your app:

```js
// In your main.js or main.ts
import '@former-ui/former/former-ui.css';
```

Make sure your consuming app includes Tailwind's base reset in your own CSS:

```css
/* In your app's main CSS file */
@tailwind base; /* Include this in your app */
@tailwind components;
@tailwind utilities;
```

### Option 2: Include Former UI in your Tailwind build

If you want to include Former UI's classes in your own Tailwind build, add the library's build files to your Tailwind `content` configuration:

```js
// tailwind.config.js
export default {
  content: [
    './index.html',
    './src/**/*.{vue,js,ts,jsx,tsx}',
    // Include Former UI's build files so Tailwind can scan them
    './node_modules/@former-ui/former/dist/**/*.js',
  ],
  theme: {
    extend: {
      // Your theme customizations
    },
  },
  plugins: [],
};
```

This way, Tailwind will generate only the classes used by both your app and Former UI.

#### Tailwind v4 (CSS-first)

If your app uses Tailwind v4’s CSS entry (for example `@import "tailwindcss"` in your main stylesheet), add Former as a **`@source`** so utilities referenced in Former’s components are generated. Paths are relative to that CSS file.

By default, Tailwind v4’s `dark` variant follows **`prefers-color-scheme`**. Former’s components expect **`dark:`** utilities to apply when a **`dark` class** sits on an ancestor (same idea as `darkMode: 'selector'` in v3). Override the variant if you toggle dark mode that way:

```css
@import 'tailwindcss';

@custom-variant dark (&:where(.dark, .dark *));

@source '../node_modules/@former-ui/former/dist';
```

You do **not** need `import '@former-ui/former/former-ui.css'` when Former is covered by your Tailwind build this way.

### Dark Mode Configuration

**Important:** Former UI uses Tailwind’s **selector**-based dark mode (`dark` class on an ancestor), not only `prefers-color-scheme`.

- **Tailwind v3 (`tailwind.config.js`):** set `darkMode: 'selector'`.
- **Tailwind v4 (CSS-first):** define a class-based `dark` variant as in the snippet above (for example `@custom-variant dark (&:where(.dark, .dark *));`). If another part of your stack also toggles a `dark` class on `<html>` from system settings, align that behavior with how you want Former to behave.

If you’re using Option 1 (importing the pre-built CSS), dark utilities are already in that bundle; you still need selector-style `dark` on a parent if you toggle dark mode with a class (same as Option 2).

## Usage

Just configure your form layout, define the components and let former do the rest.

```vue
<template>
  <div>
    <label>Former mode:</label>
    <select v-model="mode">
      <option value="build">
        build
      </option>
      <option value="edit">
        edit
      </option>
      <option value="read">
        read
      </option>
    </select>
  </div>
  <Former v-slot="{ selectedNode }" v-model:schema="schema" v-model:data="data" :mode :components>
    <main>
      <h1>My Form</h1>
      <FormContent />
    </main>

    <aside>
      <h2>Form Config</h2>
      <template v-if="mode === 'build'">
        <FormNodeProps v-if="selectedNode" />
        <FormAdd v-else />
      </template>
      <pre>{{ data }}</pre>
    </aside>
  </Former>
</template>

<script setup lang="ts">
import type { FormComponents, FormData, Mode, SchemaNode } from '@former-ui/former';
import { FormAdd, FormContent, Former, FormNodeProps } from '@former-ui/former';
import { markRaw, ref } from 'vue';

import TextInput from './TextInput.vue';

const schema = ref<SchemaNode[]>([
  {
    type: 'text',
    name: 'name',
    props: {
      label: 'Name',
      placeholder: 'Enter your name',
    },
  },
  {
    type: 'text',
    name: 'email',
    props: {
      label: 'Email',
      placeholder: 'Enter your e-mail',
      type: 'email'
    },
  },
  {
    type: 'text',
    name: 'password',
    props: {
      label: 'Password',
      placeholder: 'Enter your password',
      type: 'password'
    },
  },
]);

const components: FormComponents = {
  text: {
    label: 'Text',
    component: markRaw(TextInput),
    propsSchema: [
      {
        type: 'text',
        name: '$name',
        props: {
          label: 'Name',
          placeholder: 'Enter the name of the data field',
        },
      },

      {
        type: 'text',
        name: 'label',
        props: {
          label: 'Label',
          placeholder: 'Enter a label',
        },
      },
      {
        type: 'text',
        name: 'placeholder',
        props: {
          label: 'Placeholder',
          placeholder: 'Enter a placeholder',
        },
      },
      {
        type: 'text',
        name: 'type',
        props: {
          label: 'Text input type',
          placeholder: 'Specify the text input type e.g. "text", "password", "email", ...'
        }
      }
    ],
  },
};

const mode = ref<Mode>('edit');

const data = ref<FormData>({});
</script>
```

Of course you need to provide the relevant component implementations.
Here is a sample text input implementation that is suitable for the above sample

```vue
<template>
  <div>
    <label v-if="label" :for="id">{{ label }}</label>
    <div>
      <input :id v-model="modelValue" :disabled="mode === 'read'" :type :placeholder>
    </div>
    <div v-if="error">
      {{ error }}
    </div>
  </div>
</template>

<script setup lang="ts">
import type { FormerProps } from '@former-ui/former';

withDefaults(
  defineProps<{
    label?: string;
    type?: 'text' | 'password' | 'email';
    placeholder?: string;
  } & FormerProps>(),
  {
    type: 'text',
  },
);
const modelValue = defineModel<string>();
</script>
```

For more detailed usage example check out the [Playground](https://github.com/geprog/former/blob/main/packages/playground/src/Playground.vue) implementation.

### Path of the selected node

Next to the selected node, Former provides its path: the parents of the node from the top of the form down to it, e.g. the groups or repeaters it is in (empty for nodes at the top). The path updates when the selection changes or the selected node is moved.

- the default slot of `Former` passes it as `selectedNodePath`: `<Former v-slot="{ selectedNode, selectedNodePath }" ...>`
- the `node-actions` slot of `FormNodeProps` passes it as `path` next to `node`

### Showing nodes conditionally

Pass a `showIf` predicate to `Former` to hide nodes, e.g. depending on the data. Hidden nodes are shown highlighted in build mode, their data is removed and they are not validated. Next to the node, the form data and the schema, it gets where the node is in the data: its `path` and the `scopes` of data containing it (see the context of the validation below), e.g. to resolve the repeater item of the node, and the `components` of the form:

```ts
const showIf: ShowIfPredicate = (node, data, schema, { path, scopes }) => {
  // shown if the field `visible` of the same repeater item (or of the form) is checked
  const closest = (scopes[0].data ?? {}) as FormData;
  return !node.props?.onlyIfVisible || closest.visible === true;
};
```

For conditions written as formulas, see [`@former-ui/formula`](https://github.com/geprog/former/blob/main/packages/formula/README.md).

### The node of a component

Components rendered by Former can get the node they are rendered for with `useFormNode()`: the `node`, the `path` of its data and the `scopes` of data containing it, like the context of the validation below, read-only except for the `components` of the form, but not the `editedNode`, and whether the node `isShown` by the show if conditions of itself and its parents (hidden nodes stay rendered in build mode, but must not set their data). Components in the props form of the builder get the node whose props are edited with `useEditedNode()`: the `node`, its parents (`path`) and the whole `schema`, e.g. to offer the fields of the form as choices.

## Form data and validation

Each component validates its data with a schema built from the props of its node, e.g. `required`, `min` or `max`. Add a `validation` to its definition in the `components`, which is applied to every node of the component, including the props of the nodes in build mode. The first issue of the schema is passed as `error` to the component, while a form with an error emits `valid` as `false`.

The validation supports [Standard Schema](https://standardschema.dev), so any compliant library like [Zod](https://zod.dev), [Valibot](https://valibot.dev), [ArkType](https://arktype.io) or [Yup](https://github.com/jquense/yup) can be used, also with async schemas:

```ts
import { z } from 'zod';

const components: FormComponents = {
  number: {
    label: 'Number',
    component: NumberField,
    propsSchema: [/* ... */],
    validation: ({ required, min, max }) => {
      let schema = z.number('Not a number');
      if (min !== undefined) {
        schema = schema.min(min, `At least ${min}`);
      }
      if (max !== undefined) {
        schema = schema.max(max, `At most ${max}`);
      }
      return required
        ? schema
        : schema.nullish();
    },
  },
};
```

The second parameter of the validation is the context of the node, so the validation can be relative to other data:

- `scopes`: all scopes containing the node from the closest one to the form data, e.g. `[repeater item, group, form]` for a field in a repeater item inside of a group. Each scope has its `data`, its `path` and the `node` providing it (the group or repeater, unset for the form)
- `path`: the path of the data of the node in the form data, e.g. `['periods', 1, 'end']`
- `node`: the node itself
- `schema`: the schema of the form the node is in (while validating props, the props schema of its component)
- `components`: the components of the form the node is in
- `editedNode`: only while validating props (in the props form or the validation of the schema in build mode), the node whose props they are, with its parents (`path`) and the whole `schema`

```ts
// the end of a period must not be before the start of the same repeater item
const validation: FormFieldType['validation'] = (props, { scopes }) => {
  // the data of a scope is unset until something was filled in
  const { start } = (scopes[0].data ?? {}) as FormData;
  const end = typeof start === 'number'
    ? z.number().min(start, 'The end must be after the start')
    : z.number();
  return end.nullish();
};
```

Data from outside of the form (e.g. options loaded from a server) can be used by creating the `components` in a function receiving it.

Hidden nodes (see [`showIf`](#showing-nodes-conditionally)) are not validated.

While an async schema is pending, the form emits `valid` as `false`. If the validation throws or its promise rejects (e.g. a server isn't reachable), the message of the error is passed as `error` to the component.

When the user clears a field, its value is set to `null` instead of being removed from the data. This way the key survives JSON serialization and e.g. a preset value is not applied again after the data was saved and loaded. A field that was never filled in is `undefined`, so check for both when testing for an empty value. The exported `hasValue` helper treats `undefined`, `null`, `''`, `false` and empty lists and objects without any filled in value as empty, while a list with items counts as filled in even if its items are empty. With a schema, optional fields therefore need to accept `null` as well, e.g. with `.nullish()` of Zod. Cleared props on the other hand are passed to the `validation` (like to the components) as not set.

## Ready-to-use components

If you use [Nuxt UI](https://ui.nuxt.com), [`@former-ui/preset-nuxt-ui`](https://github.com/geprog/former/blob/main/packages/preset-nuxt-ui/README.md) provides form components for text, numbers, dates, selections, file uploads, groups, columns, repeaters and more.
