# Web component consolidation

Keep shadcn base-nova, Tailwind tokens and Base UI. Borrow Mantine’s convenient field props without adding a second UI runtime. Preserve the visual identity and pt-BR interactions across student and instructor screens.

## Component ownership

Under `apps/web/src/components/`, dependencies flow from features to shared patterns to primitives. Features may also consume primitives directly.

| Directory | Responsibilities |
| --- | --- |
| `ui/` | Wrap Base UI behavior and native elements. Own focus styles, sizes, disabled and invalid states, tokens and CVA variants. |
| `shared/` | Compose reusable patterns such as TextField, ChoiceCard, Pagination and ConfirmDialog. Accept values and callbacks from consumers. |
| `instructor/`, `rehearsal/`, `settings/` | Own workflow state, copy, shortcuts, media lifecycle and integration with domain APIs. |

Move existing components as their consumers migrate. Keep specialized controls local. Avoid reimplementing keyboard handling, positioning or focus management when Base UI provides it. Use native selects for simple options, Base UI Select for rich options and Combobox for searchable choices. Use Popover for interactive help and Tooltip for brief noninteractive hints.

## Field API

```tsx
<TextField
  name="roomName"
  label="Nome da sala"
  description="Visível para os estudantes."
  error={errors.name}
  required
  value={name}
  onChange={(event) => setName(event.currentTarget.value)}
/>
```

`shared/text-field.tsx` provides `TextField` and `TextareaField`. Every prop other than `label`, `description`, `error` and `fieldClassName` goes to the control, including refs, names, ids and native events. `required` stays a native attribute. The caller decides validity: a non-empty `error` marks the control invalid and describes it until the caller clears it. Both controlled and uncontrolled values work.

For custom layouts, compose the parts in `ui/field.tsx`: `Field`, `FieldLabel`, `FieldDescription` and `FieldError` over [Base UI Field](https://base-ui.com/react/components/field). `Input`, `Textarea` and `NativeSelect` render through Base UI's field control. Inside a `Field`, each gets a generated id unless one is supplied, a label, and an `aria-describedby` that lists caller ids first, then the visible description and error. `FieldError` shows only the caller's message, never the browser's unlocalized validation text. `NativeSelect` is shadcn's base-nova component, with `sm` and default sizes that match `Input`.

## Delivery sequence

Start with fields as a vertical slice. Navigation and selection can proceed independently once ownership is agreed. Finish with feedback and documentation using the migrated screens as examples. Ship each issue in a focused PR so each change can be reviewed and reverted independently.

### [Unify form fields and native selects across instructor and student screens](https://github.com/Unidade/rehearsal/issues/49)

Compose Base UI Field and Input with shared label, description and error parts. Expose a Mantine-inspired TextField with label, description, error and required props. Forward refs, names, IDs and native events. Merge caller-provided description IDs. Migrate draft fields and evidence grading. Use NativeSelect for grading, student room filters, settings and microphone selection. Preserve compact sizing, form payloads, default device and disabled states.

Test accessible names, unique IDs across repeated forms, hint and error associations, clearing errors and submitted values.

### [Replace manual rehearsal tabs and clarify room wizard navigation](https://github.com/Unidade/rehearsal/issues/50)

Use controlled Base UI Tabs with List, Tab, Indicator and associated Panels for Conversa and Atividades. Keep the existing view state, Alt shortcuts, progress, reduced motion and mounted session resources. Use ordered navigation with aria-current="step" for the wizard. Remove tab semantics from steps and panels together. Keep reachability in the existing authoring model and retain issue indicators.

Test arrows, Tab order, shortcuts, focus after transitions and blocked steps. Switch repeatedly with an unsaved activity and active audio to verify continuity.

### [Consolidate actions, pagination and single-choice cards](https://github.com/Unidade/rehearsal/issues/51)

Use Button for standard actions, retaining link semantics for router links. Extract controlled pagination with localized labels and boundary states. Preserve specialized voice and waveform controls. Build ChoiceGroup and ChoiceCard on Base UI Radio Group for exclusive choices. Keep preview and playback buttons outside radio targets. Migrate avatar, background and voice selectors where semantics match.

Test pagination boundaries, keyboard selection, focus visibility and preview without selection. Verify selected and disabled presentation on narrow screens.

### [Standardize feedback patterns and document web component conventions](https://github.com/Unidade/rehearsal/issues/52)

Inventory repeated empty, loading, status and error presentations. Extract only recurring patterns using tokenized Alert, Badge or Spinner primitives and shared EmptyState compositions. Reuse ConfirmDialog for matching flows. Document ui, shared and feature boundaries in apps/web/README.md with examples from the preceding migrations. Explain native controls, Base UI composition, CVA variants and justified exceptions.

Verify actionable errors, retry behavior, one announcement per status change, reduced motion and consistent spacing. Record migrated consumers and remaining intentional exceptions.

## Verification

Capture existing behavior before replacing controls. Add regression tests at the consumer boundary and interaction tests for shared behavior. Write them as `*.browser.test.tsx` files, which run in headless Chromium through [Vitest Browser Mode](https://vitest.dev/guide/browser/component-testing), so accessible names, descriptions, focus and keyboard behavior come from a real browser. Compare desktop and mobile layouts, keyboard focus, screen reader announcements, contrast and reduced motion. Include evidence in each implementation PR.

Run `pnpm --filter @rehearsal/web check-types`, `pnpm --filter @rehearsal/web test` and `pnpm --filter @rehearsal/web build`. Run `pnpm verify` before pushing implementation changes.
