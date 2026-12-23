<script setup lang="ts">
export type UiIconName =
  | 'activity'
  | 'check'
  | 'compass'
  | 'copy'
  | 'cpu'
  | 'cursor'
  | 'diff'
  | 'download'
  | 'edit'
  | 'eye'
  | 'eye-off'
  | 'fit'
  | 'folder'
  | 'folder-minus'
  | 'folder-plus'
  | 'hand'
  | 'help'
  | 'image'
  | 'info'
  | 'layout'
  | 'lock'
  | 'map'
  | 'palette'
  | 'pause'
  | 'pin'
  | 'play'
  | 'plus'
  | 'redo'
  | 'reset'
  | 'route'
  | 'search'
  | 'settings'
  | 'sliders'
  | 'sparkle'
  | 'square'
  | 'stop'
  | 'target'
  | 'trash'
  | 'undo'
  | 'ungroup'
  | 'unlock'
  | 'users'
  | 'x'
  | 'zap';

const props = withDefaults(
  defineProps<{
    name: UiIconName;
    size?: number;
  }>(),
  { size: 14 }
);

const PATHS: Record<UiIconName, string> = {
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
  check: 'M20 6 9 17l-5-5',
  compass: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.2 5.8-2.1 6.3-6.3 2.1 2.1-6.3 6.3-2.1Z',
  copy: 'M8 8h12v12H8z M4 16V4h12',
  cpu: 'M7 7h10v10H7z M9 2v3 M15 2v3 M9 19v3 M15 19v3 M2 9h3 M2 15h3 M19 9h3 M19 15h3',
  cursor: 'M5 3l14 9-6 1.5L9.5 20 5 3z',
  diff: 'M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4 M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4 M12 2v20',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 20h16',
  edit: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  'eye-off':
    'M17.9 17.9A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9 M9.9 4.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2 M14.1 14.1a3 3 0 0 1-4.2-4.2 M2 2l20 20',
  fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z',
  'folder-minus': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M9 13h6',
  'folder-plus': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M12 10v6 M9 13h6',
  hand: 'M18 11V6a1.5 1.5 0 0 0-3 0v4 M15 10V4.5a1.5 1.5 0 0 0-3 0V10 M12 10V5.5a1.5 1.5 0 0 0-3 0V12 M9 12l-1.8-1.8a1.5 1.5 0 0 0-2.1 2.1L9 19a6 6 0 0 0 9-5v-3z',
  help: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-2.5 7.5a2.5 2.5 0 0 1 4.8.8c0 1.7-2.3 2.2-2.3 3.7 M12 17.5h.01',
  image:
    'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M21 15l-5-5L5 19',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 16v-4 M12 8h.01',
  layout: 'M3 4h7v7H3z M14 4h7v5h-7z M14 13h7v7h-7z M3 15h7v5H3z',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z M9 4v14 M15 6v14',
  palette: 'M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4a5 5 0 0 0 0-9h-4z',
  pause: 'M7 5h3v14H7z M14 5h3v14h-3z',
  pin: 'M12 17v5 M7 4h10l-1.5 6 2.5 3H6l2.5-3L7 4z',
  play: 'M6 4l14 8-14 8V4z',
  plus: 'M12 5v14 M5 12h14',
  redo: 'M20 9H9a5 5 0 0 0 0 10h4 M16 5l4 4-4 4',
  reset: 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5',
  route:
    'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M8 17h5a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h5',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4.2-4.2',
  settings:
    'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1-2 3.5-.2-.1a1.6 1.6 0 0 0-1.9.3l-.1.1h-4l-.1-.1a1.6 1.6 0 0 0-1.9-.3l-.2.1-2-3.5.1-.1a1.6 1.6 0 0 0 .3-1.8v-.2a1.6 1.6 0 0 0-.3-1.8l-.1-.1 2-3.5.2.1a1.6 1.6 0 0 0 1.9-.3l.1-.1h4l.1.1a1.6 1.6 0 0 0 1.9.3l.2-.1 2 3.5-.1.1a1.6 1.6 0 0 0-.3 1.8z',
  sliders: 'M4 7h16 M4 17h16 M9 4v6 M15 14v6',
  sparkle: 'M12 3l2 5.5L19.5 10.5 14 12.5 12 18l-2-5.5-5.5-2L10 8.5 12 3z',
  square: 'M4 4h16v16H4z',
  stop: 'M6 6h12v12H6z',
  target:
    'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6',
  undo: 'M4 9h11a5 5 0 0 1 0 10h-4 M8 5L4 9l4 4',
  ungroup: 'M4 4h7v7H4z M13 13h7v7h-7z M15 5l4 4 M19 5l-4 4',
  unlock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 7.6-1.6',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 20a6 6 0 0 1 12 0 M16 11a3 3 0 1 0 0-6 M17 20a5 5 0 0 1 5-4.5',
  x: 'M6 6l12 12 M18 6L6 18',
  zap: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
};
</script>

<template>
  <svg
    class="ui-icon"
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="PATHS[props.name]" />
  </svg>
</template>

<style scoped>
.ui-icon {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: -0.15em;
}
</style>
