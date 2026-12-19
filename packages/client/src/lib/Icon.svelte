<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte';

  let {
    icon: Icon,
    size = '1em',
    strokeWidth = 2,
    label,
    class: className = '',
  }: {
    icon: LucideIcon;
    size?: string | number;
    strokeWidth?: number;
    label?: string;
    class?: string;
  } = $props();
</script>

<Icon
  {size}
  {strokeWidth}
  class="app-icon {className}"
  aria-hidden={label ? undefined : 'true'}
  aria-label={label}
/>
