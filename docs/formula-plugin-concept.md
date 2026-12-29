# Concept: `@former-ui/formula` – mathjs formulas for Former

Status: draft

## 1. Goal

Allow schema authors to write mathjs formulas wherever a static value is too limited:

- **`showIf`**: `$hasBasement and $basement.height > 2`
- **Dynamic constraints**: `min`, `max`, `stepSize` and similar, e.g. `max = $dimensions.width * 0.8`
- **Presets**: `presetFormula = $rows_item.width * $rows_item.height`
- **Computed fields**: a read-only field that shows the result of a calculation
- **Named formulas**: reusable calculations that other formulas reference.

Authors should get IDE-like help per formula: completion, hover docs, signature help, diagnostics and formatting. That help depends on where the formula sits: the expected result type, the variables in scope and the surrounding repeater items.

## 2. Package layout

```
packages/
  formula/          @former-ui/formula          (no UI, no tiptap; runs on the server too)
  formula-editor/   @former-ui/formula-editor   (Vue + tiptap editor component, depends on formula)
```

Why two packages:

- Evaluation must run without a DOM, e.g. on a server that renders PDFs or calculates prices, so tiptap must not be pulled in there.
- Some consumers only need `showIf` and calculations and bring their own input.
- `mathjs` is a **peer dependency** of `formula`. The app passes in its own `math` instance. **Decided:** the default and documented setup is the full bundle (`create(all)`). A curated subset can come later without API changes, because the instance is injected.

`@former-ui/formula` has two entry points (**decided**):

- `@former-ui/formula`: engine, sources, analysis, language service. No Vue, so it can be imported from Nitro or Node.
- `@former-ui/formula/vue`: `useFormula`, `provideFormulaSources`, `withFormulaProps`, `showIf` integration. Vue and `@former-ui/former` are peer dependencies of this entry only.

`@former-ui/former` gets a few small core changes (§5), but no dependency on mathjs.

## 3. Core: `@former-ui/formula`

### 3.1 Engine

```ts
import { createFormulaEngine } from '@former-ui/formula';
import { all, create } from 'mathjs';

const engine = createFormulaEngine({
  math: create(all),
  prefix: '$', // mandatory for every variable (decided); only the character is configurable. Keeps variables apart from mathjs symbols (`e`, `i`, `pi`, units like `t`)
  itemSuffix: '_item', // `$rows_item` = current item of repeater `rows`
  missingValue: '', // what an unset variable evaluates to ("" so equalText/compare don't throw)
  functions: { formatMoney }, // extra functions, documented for intellisense (§4.3)
  disabledFunctions: 'unsafe', // default: import, createUnit, evaluate, parse, compile, simplify, derivative, resolve, …
});
```

Responsibilities:

- `engine.compile(text)`: normalize the text (comments, NBSP, newlines), then `math.compile`, with an **LRU cache keyed by text**, instead of parsing on every evaluation. With dozens of reactive `showIf`s per form, caching the compiled formula pays off.
- `engine.evaluate(text, scope, { expect?: 'number' | 'boolean' | 'string' })`: returns `undefined` on error, on a `ResultSet` (more than one statement) or when the type doesn't match. A mathjs `Unit` or matrix counts as a mismatch unless `expect: 'any'`.
- **Scope as a `Map`-like object instead of string rewriting.** mathjs accepts any object with `get/set/has/keys`. The scope resolves lazily:
  - `$a.b` resolves to the value at that path in the form data, or `missingValue`.
  - A repeater whose data is not an array resolves to `[]`.
  - Variables of external sources (§3.6) are resolved through their source.
  - A variable backed by a formula (a formula source, §3.6) is evaluated on first access and memoized for the rest of the evaluation. Recursion is tracked with an "in progress" set, so a **cycle becomes a clear error** instead of a stack overflow.

  So formulas are never rewritten with regexes, and named formulas don't have to be ordered by their dependencies beforehand. Mutations by assignments stay in a child scope, so the data doesn't have to be cloned for each evaluation.

### 3.2 Variables

A variable is described like this:

```ts
type FormulaVariable = {
  name: string; // without prefix: 'dimensions.width', 'rows_item.width', 'total'
  label?: string; // shown in completion / chips
  description?: string; // hover
  type?: 'number' | 'string' | 'boolean' | 'date' | 'list' | 'object' | 'unknown';
  options?: { value: string; label?: string }[]; // select/radio → completion inside equalText(…, '|')
  itemOf?: string; // 'rows' for rows_item.* (scope check, §3.4)
  source?: { kind: 'field'; nodeId?: string; path: DataPath } | { kind: 'formula'; name: string } | { kind: 'external'; href?: string };
  group?: string; // completion grouping ("Fields", "Calculations", "Context")
};
```

Variable providers are composed:

- `schemaVariables(schema, components, options)`: derives the variables of a schema. It uses Former's `nodeChildren` and `isNodeLayoutComponent`. For lists (`components[type].isList`) it emits `rows` (type `list`) and `rows_item.*`. The value type per component type and where to read the options from are configurable:
  ```ts
  schemaVariables(schema, components, {
    valueTypes: {
      number: 'number',
      checkbox: 'boolean',
      select: 'string',
      date: 'date'
    },
    options: node => node.props?.options,
  });
  ```
- Each external source (§3.6) describes its own variables.

### 3.3 Analysis (single pass)

`engine.analyze(text, context)` parses once and caches by `text` plus the identity of `context`. It returns:

```ts
type Analysis = {
  ast?: MathNode; // undefined on syntax error
  tokens: Token[]; // own lexer, works on half-typed input → highlighting
  references: Reference[]; // { token: '$dimensions.width', from, to, variable?: FormulaVariable }
  diagnostics: Diagnostic[]; // { from, to, severity, code, message params }
  inferredType?: VariableType; // light inference: comparisons/and/or/not/equalText → boolean, arithmetic → number
};
```

Diagnostics carry **source ranges** (`from`/`to`), so the editor can underline them:
`syntax`, `block`, `unknown-variable`, `unknown-function`, `out-of-scope` (repeater item), `not-text-comparable`, `unknown-option`, plus new ones: `type-mismatch` (e.g. a `showIf` that is not boolean), `self-reference` (a field's `max` that references the field itself), `cycle` (named formulas).

mathjs nodes don't carry source positions. Ranges come from matching the AST references to the lexer tokens in order, which the lexer can do because it already knows every `$…` token's offset.

Messages are **codes + params**, not strings. The app translates them, the same way the presets translate validation messages via `t`.

### 3.4 Formula context

The context is the input that makes help specific to each formula:

```ts
type FormulaContext = {
  variables: FormulaVariable[];
  expect?: 'boolean' | 'number' | 'string' | 'any'; // showIf → boolean, min/max → number
  loopScopes?: string[]; // repeaters whose item exists around the formula without `map`
  self?: string; // variable name of the node the formula belongs to (self-reference check)
  allowStatements?: boolean;
};
```

`loopScopes` can be **derived from Former's `DataScope[]`**: every scope whose `node` is a list contributes its name.

### 3.5 Former integration helpers

```ts
// <Former :show-if="showIf">
const showIf: ShowIfPredicate = createShowIf(engine);

// Lets props be fixed values or `<prop>Formula` formulas (props form, validation, rendering), see §3.7
withFormulaProps(components, formulaProps);

// For components: evaluate a formula reactively in the node's data scope and the provided sources (§3.6)
useFormula(() => props.presetFormula, { expect: 'number' }); // → { value: ComputedRef, isPending: ComputedRef }
// combines with Former's existing usePresetValue:
usePresetValue(modelValue, useFormula(() => props.presetFormula));

// Standard Schema validating a formula *as a prop*, so invalid formulas mark the node invalid in build mode
// (plugs straight into Former's isNodeValid / propsValidity)
formulaPropValidation(engine, context);
```

### 3.6 External data (sources)

Formulas often need data that is not in the form, for example:

- context values: address fields, `date`, `today`;
- computed results: `price.total`, `price.services`, …;
- data of _other_ forms, each under its own name;
- configuration values: `vat`;
- named formulas, which are formulas themselves (see "formula sources" below);
- extra functions: `formatMoney`.

All of these are the same thing for the formula package: **something that provides variables (for intellisense and validation) and values (for evaluation)**. The package models this as a **source**:

```ts
type FormulaSource = {
  id: string;
  // optional path prefix: namespace 'context' → `$context.today`. Without a namespace the variables are top-level (`$taxRate`)
  namespace?: string;
  // descriptors for completion, hover and the unknown-variable check
  variables: MaybeRefOrGetter<FormulaVariable[]>;
  // values for evaluation: a (reactive) object read by path, or a resolver for values that are expensive to compute
  values: MaybeRefOrGetter<Record<string, unknown>> | ((path: string) => unknown);
  // extra functions with docs, e.g. formatMoney
  functions?: Record<string, FormulaFunction>;
  // while true, values are treated as missing and evaluation results are marked as pending
  pending?: MaybeRefOrGetter<boolean>;
};
```

The core ships helpers for the common kinds:

| Helper                                                      | For                                                   | Variables come from                                | Values come from                                                                         |
| ----------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `valueSource({ id, namespace, values, describe })`          | plain data, e.g. `vat`, `today`, `price.*`            | explicit descriptors                               | the object                                                                               |
| `schemaSource({ id, namespace, schema, data, components })` | the data of another Former form, e.g. an address form | `schemaVariables(schema)`                          | the form data                                                                            |
| `formulaSource({ id, formulas })`                           | named formulas                                        | the formula names (type inferred from the formula) | each formula is evaluated lazily in the same scope, with memoization and cycle detection |

The form being edited or filled is **the implicit `form` source**. It is always present, has no namespace, and its values are read relative to the node's `DataScope`s (repeater items included).

**Named formulas** are formulas stored under a name, for example `area = $dimensions.width * $dimensions.height`, which other formulas then use as `$area`. They are not form fields and have no input; they are only calculated. In the package they are just one kind of source (`formulaSource`). The app loads them, e.g. from its database, and passes them in. Former itself does not need to know anything about them.

**Providing sources:**

- Engine-wide: `createFormulaEngine({ sources: [...] })`, for data that is the same everywhere.
- Per component subtree (`@former-ui/formula/vue`): `provideFormulaSources(() => [context, namedFormulas])` above a `<Former>`. The editor and `useFormula` below it see the provided sources, so e.g. one builder of an app can see other variables than another.
- On the server: `engine.evaluate(text, { sources: [...] })` with plain objects.

**Reactivity.** The lazy scope only reads the variables a formula actually references. When the values are reactive (refs, `reactive`, Former's data), Vue tracks exactly those reads, so `useFormula` and `showIf` re-evaluate only when a referenced value changes. This happens without a manual dependency list.

**Asynchronous data.** mathjs evaluates synchronously, so a source never returns promises. The app loads the data (e.g. `useLazyFetch`) and passes a ref. While the source is `pending`, its values are missing (`missingValue`). `useFormula` exposes `isPending`, so a `showIf` can, for example, keep a field hidden while the data is loading.

**Name collisions.** A field named `taxRate` would shadow the external `$taxRate`. Namespacing is optional (**decided**) and is not a way to avoid collisions: it only moves them to the namespace, because a field could just as well be named `context`. Collisions are handled by checking the first path segment of every variable instead:

- `engine.reservedNames(context)` lists the first segments taken by the external sources. That is the namespace for a namespaced source and every top-level name for the others. The `$name` prop of the components is validated against it, so a colliding field can't be created in the builder.
- Two external sources that claim the same first segment are a configuration error. `provideFormulaSources` and `createFormulaEngine` report it in development.
- A collision can still exist in stored data, e.g. a schema that was built before a source was added. `analyze` then reports an `ambiguous-variable` diagnostic on every reference. Evaluation stays deterministic, in this order: the repeater item, then the form, then the external sources in the order they were provided.

**In the editor**, sources are completion groups ("Fields", "Context", "Named formulas"). A variable's `source` makes the hover show where it comes from, and its `href` becomes the link in the referenced-variables panel.

### 3.7 Formula props and the presets (decided: separate props)

Formula props are stored under their own key next to the static prop: `min` and `minFormula`. Rules:

- The props form shows **one field per prop** with a switch between "fixed value" and "formula" (**decided**). Switching removes the other key, so only one of them is set. The formula key marks the formula mode even without a formula (`null`), so the shown field is the validated one. The fixed value keeps the preset's own input (e.g. the date picker), and a schema stays valid without the formula package.
- If a formula prop is set, it **wins** over the static prop (only relevant for schemas edited by hand).
- If the formula evaluates to `undefined` (syntax error, missing data, wrong type), the constraint is **not applied**. It does not fall back to the static value, because that would mix two different meanings without showing it.

The presets must not depend on mathjs. So the combination works in three layers:

1. **The preset only declares which props may be formulas.** `@former-ui/preset-nuxt-ui` exports plain metadata, without any dependency on the formula package:

   ```ts
   export const formulaProps = {
     number: {
       min: 'number',
       max: 'number',
       stepSize: 'number',
       preset: 'number'
     },
     slider: { min: 'number', max: 'number', stepSize: 'number' },
     date: { min: 'date', max: 'date', preset: 'date' },
     date_range: { min: 'date', max: 'date' },
     time: { min: 'string', max: 'string' },
     repeater: { minItems: 'number', maxItems: 'number' },
     text: { preset: 'string' },
     // … plus `showIf: 'boolean'` for every component
   } satisfies FormulaPropsMap;
   ```

   The preset already knows its props best, and the list stays next to the code that uses them. The type `FormulaPropsMap` is a plain type that can be declared in `@former-ui/former`, so the preset doesn't need the formula package even for types.

2. **The formula package applies the metadata to any components map:**

   ```ts
   import { withFormulaProps } from '@former-ui/formula/vue';
   import { formulaProps, useFormComponents } from '@former-ui/preset-nuxt-ui';

   const components = computed(() => withFormulaProps(useFormComponents().value, formulaProps, {
     editor: 'formula', // component type used for formula props in the props form
     label: (prop, t) => t('formula_for', { prop }),
   }));
   ```

   For each component and each listed prop, `withFormulaProps`:
   - **replaces the static prop in `propsSchema` with a switch** (an internal layout component) whose children are the static prop (category `value`) and the `<prop>Formula` field (category `formula`), rendered with the formula editor and configured with `expect: <type>`;
   - **wraps `validation`**: it evaluates the formula props in the node's scope, puts the results in place of the static props, and calls the original validation. The preset's `numberValidation` stays unchanged;
   - **wraps `component`** in a small wrapper component that evaluates the formula props with `useFormula` and passes the results as the static props. `Number.vue` then gets a computed `max` for its `UInputNumber` without knowing about formulas. Because of this, Former does not need a `resolveProps` hook;
   - adds a `showIf` formula prop to every component, because the preset has none today.
   - `preset` formulas are passed to the existing `usePresetValue`, so they are applied once, like static presets.

3. **The app adds the editor component** to the components map, e.g. `formula: { component: FormulaEditor, internal: true, … }`. `internal: true` keeps it out of the "add field" list, because it is only meant for the props form. For now the app registers the **unstyled editor** itself (**decided**). Whether `@former-ui/preset-nuxt-ui` should ship a styled variant is decided after using it.

Apps that don't use the preset write their own `FormulaPropsMap`, or only use `showIf` and `useFormula`.

## 4. Editor: `@former-ui/formula-editor`

### 4.1 Language service (editor-agnostic, lives in `formula`)

```ts
interface FormulaLanguageService {
  analyze: (text, ctx) => Analysis;
  complete: (text, offset, ctx) => { from: number; to: number; items: CompletionItem[] };
  hover: (text, offset, ctx) => HoverInfo | undefined; // variable label/type/options/source, function docs
  signatureHelp: (text, offset, ctx) => SignatureInfo | undefined;
  format: (text) => string | undefined; // undefined = refused
}
```

It lives in the core package and has no editor dependency, for three reasons:

- A document editor embedding formulas (e.g. `{{ … }}` in tiptap) can use the same service.
- It can be unit-tested without a DOM.
- Switching the editor (§4.4) does not touch it.

Context-dependent completion is computed from the caret using the lexical scanner, so it works on half-typed text:

| Caret situation                                                                                                            | Offered                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| after `$` / inside `$dimensions.`                                                                                          | variables in scope (filtered by `loopScopes` + enclosing `map` frames), path-segment completion |
| identifier without `$`                                                                                                     | functions (mathjs + custom), constants, keywords `and or not`                                   |
| inside a string literal that is an argument of `equalText`/`compareText` whose other argument is a variable with `options` | that variable's option values                                                                   |
| `map($rows, f(`                                                                                                            | suggests `$rows_item` as the parameter                                                          |
| ranking                                                                                                                    | `expect: 'boolean'` ranks comparison functions and boolean variables higher                     |

Function docs come from **mathjs' embedded docs** (`math.expression.embeddedDocs`: syntax, description, examples, seealso). The descriptions are English only. Custom functions provide the same shape.

### 4.2 tiptap editor

`<FormulaEditor v-model="text" :context :service />` is a component that can be used as a Former component (`type: 'formula'`) inside a `propsSchema`.

tiptap setup, deliberately minimal:

- **Schema**: `doc > paragraph+ > (text | variable)*`. No marks, paste as plain text, Enter inserts a new paragraph (= newline). Serialization: paragraphs joined with `\n`, and a `variable` node becomes `$name`. Parsing a string back into the doc is the inverse, so the **stored value stays a plain string**.
- **`FormulaHighlight`**: decorations from `analysis.tokens` (variables, functions, numbers, strings, comments, operators).
- **`FormulaDiagnostics`**: wavy-underline decorations from `analysis.diagnostics`, with a tooltip on hover.
- **`FormulaCompletion`**: built on `@tiptap/suggestion`. Its `findSuggestionMatch` is replaced by `service.complete(...)`, so one popup serves every trigger (`$`, identifier characters, inside string literals), not only `$`.
- **`FormulaHover`** and **signature help** tooltips (floating-ui, as tiptap's BubbleMenu uses).
- **Variable chips (optional)**: an inline atom node that renders the label, e.g. "Dimensions › Width", instead of `$dimensions.width`, while the stored text keeps the technical name. Toggle with a prop, because some authors prefer seeing the raw text.
- **Format** command (`Alt+Shift+F`) as a single undoable transaction that keeps the caret in place.
- **Referenced variables** panel (a list with links to their definitions), fed by `analysis.references`.
- Headless styling: data attributes and classes, plus a slot for the completion item, so `preset-nuxt-ui` can style it.

### 4.3 Per-formula configuration in the props schema

```ts
const propsSchema: SchemaNode[] = [
  {
    type: 'formula',
    name: 'showIf',
    props: { label: 'Show if', expect: 'boolean' }
  },
  {
    type: 'formula',
    name: 'maxFormula',
    props: { label: 'Maximum', expect: 'number' }
  },
];
```

The editor builds its `FormulaContext` from:

- the **edited schema**, through `schemaVariables`;
- the **selected node and its path**. Former already provides `selectedNode` and `selectedNodePath` since #113. The path yields `loopScopes` (the repeaters above the node) and `self`;
- the `expect` prop;
- the external sources provided by the app (`provideFormulaSources`, §3.6).

### 4.4 Why tiptap, and the alternative

tiptap fits the requirements here: inline variable chips as real nodes, and the same stack as document editors built on tiptap, which can share extensions for embedded `{{ }}` formulas.

**CodeMirror 6** is the code-editor-native alternative. It has autocomplete, lint, hover tooltips, bracket matching and a Lezer grammar built in, and needs less custom code. Chips are possible as replace-widgets but are less natural. Because the language service is editor-agnostic, a CodeMirror adapter could be added later without touching the core. **Recommendation: tiptap first**, for the chips and the shared document-editor integration.

## 5. Changes needed in `@former-ui/former`

1. **`ShowIfPredicate` needs the node's data scopes.** Today it is `(node, data, schema)`, so a field inside a repeater item cannot evaluate `$rows_item.x`. Proposal (non-breaking, appended argument):
   ```ts
   type ShowIfPredicate = (node, data, schema, context: { path: DataPath; scopes: DataScope[] }) => boolean;
   ```
   `useNode` already has `dataScopes` where it calls `showIf`. The internal predicate becomes `(node, scopes)`. The same applies to `useHasContent`.
2. **Validation already receives `ValidationContext.scopes`.** The root scope holds the full form data, so formula props can reference any field. No change needed, but add a test that validation re-runs when a referenced field elsewhere changes. `useMaybeAsync` tracks reactive reads, which should cover this.
3. **Export a composable for the node's data scopes.** `useFormula` and the component wrapper of `withFormulaProps` (§3.7) need the `dataScopes` of the node they render in. Today that is only available through Former's internal `inject('dataScopes')`. Proposal: export `useDataScopes()` (or a `useFormNode()` returning node, path and scopes).
4. **Expose the edited schema to nested props forms.** The playground currently works around this with `playgroundSchemaKey`. A `provide('schema')`, or including it in the slot, would let the formula editor in `FormNodeProps` see the whole form.
5. **Export the `FormulaPropsMap` type** (§3.7), so presets can declare their formula props without depending on the formula package.

A `resolveProps` hook on `<Former>` is **not** needed, because `withFormulaProps` wraps the components instead (§3.7).

## 6. Phases

1. **Core**: engine (lazy scope, compile cache, safe defaults, full mathjs bundle), sources (`valueSource`, `schemaSource`, `formulaSource`, implicit `form` source), `schemaVariables`, `analyze` with ranges, `showIf`, `useFormula`, `withFormulaProps`, the `formulaProps` metadata in preset-nuxt-ui, and the Former changes 5.1, 5.3, 5.4 and 5.5. Add a playground demo with a `showIf` formula, a `max` formula and an external source.
2. **Editor**: language service (completion, hover, signature help, format) and the tiptap `FormulaEditor`.
3. **Extended**: document editors use the language service for embedded `{{ }}` formulas. Then type inference and diagnostics such as `type-mismatch`.

## 7. Decisions

Decided:

- **Formula props** are stored as separate props (`minFormula`), edited with one switchable field per prop. The preset declares them as metadata, and `withFormulaProps` applies them (§3.7).
- **The `$` prefix is mandatory** for every variable. Only the character is configurable.
- **Named formulas** are a kind of external source (`formulaSource`, §3.6), not a separate feature.
- **mathjs**: the full bundle (`create(all)`), injected by the app.
- **Entry points**: `@former-ui/formula` without Vue, `@former-ui/formula/vue` for the Vue and Former integration.
- **Namespacing** of external sources is optional. Collisions are prevented by `reservedNames` and the `ambiguous-variable` diagnostic, not by namespaces (§3.6).
- **Editor styling**: the unstyled editor is registered by the app. A styled variant in `@former-ui/preset-nuxt-ui` is reconsidered once the unstyled one has been used.
