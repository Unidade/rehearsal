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

## Proposed field API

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

Compose the same Field, Label, Description, Error and control parts for custom layouts. Generate stable IDs unless supplied, associate visible hints and errors, and preserve caller descriptions. Support controlled and uncontrolled inputs. Keep validation decisions with the caller.

## Delivery

Each step ships as one focused pull request; scope and tests are in its issue. Start with fields; navigation and selection can follow in any order; finish with feedback and documentation.

1. [Unify form fields and native selects](https://github.com/Unidade/rehearsal/issues/49)
2. [Replace manual rehearsal tabs and clarify room wizard navigation](https://github.com/Unidade/rehearsal/issues/50)
3. [Consolidate actions, pagination and single-choice cards](https://github.com/Unidade/rehearsal/issues/51)
4. [Standardize feedback patterns and document web component conventions](https://github.com/Unidade/rehearsal/issues/52)

Capture existing behaviour before replacing a control and add tests at the consumer boundary. Compare desktop and mobile layouts, keyboard focus, screen-reader announcements, contrast and reduced motion.
