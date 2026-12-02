// The colour of a workflow label (ADM-1413). The server stores a colour NAME (organize.LABEL_COLORS); the page draws
// it with theme tokens, so a label reads in both themes. An unknown name is drawn grey.
const COLORS = {
  gray: 'var(--vm-ink-faint)',
  red: 'var(--vm-danger)',
  orange: 'color-mix(in srgb, var(--vm-danger) 45%, var(--vm-amber))',
  amber: 'var(--vm-amber)',
  green: 'var(--vm-green)',
  teal: 'var(--vm-teal)',
  blue: 'var(--vm-link)',
  indigo: 'var(--vm-primary)',
  purple: 'var(--vm-violet)',
  pink: 'var(--vm-pink)',
}

export const labelColor = (name) => COLORS[name] || COLORS.gray
