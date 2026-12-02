## Installation

`Input` ships with the kit in `packages/ui/src/components/input.tsx`; there is nothing to install. It is built on Base UI's input.

```showcase-example
c-input-1
```

## Usage

```tsx
import { Input } from "@workspace/ui/components/input";
```

```tsx
<Input id="email" label="Email" type="email" autoComplete="email" aria-invalid={isInvalid} />
```

A form field takes its name through `label`: the label rests inside the empty box and rises onto the border, through a gap cut to its width, on focus or once the field holds a value. The placeholder shows only while the field has focus. With a `label`, `className` styles the outlined box (its width and height) and `controlClassName` the typed text. `Textarea`, `PasswordInput`, `SelectTrigger`, `DatePicker`, `NativeSelect`, `InputGroup` (with `htmlFor`) and `ComboboxInput` take the same `label`, so every field of a form looks alike.

A box with no visible label (a search box, a table filter) leaves `label` out and is named with `aria-label` or a screen-reader-only `Label`.

`inputVariants`, also exported from `@workspace/ui/components/input`, gives the same look to a field that cannot be an `Input`.

## Examples

### Floating label

```showcase-example
c-input-32
```

### With a description

```showcase-example
c-input-3
```

### Error message

```showcase-example
c-input-5
```

### Character counter

```showcase-example
c-input-6
```

### Native types

```showcase-example
c-input-12
```

## API Reference

```showcase-api

```

## Accessibility

- `Input` is a native `input`, named by a `Label` tied with `htmlFor`.
- `aria-invalid` both styles the error and announces it; link the message with `aria-describedby`.
- `disabled` removes the field from the tab order; `readOnly` keeps it focusable and readable.
