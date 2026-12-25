import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHORTCUT_BINDINGS,
  getEffectiveBindings,
  matchesKeyCombo,
  normalizeKeyCombo,
  resolveShortcutAction,
} from '../keyboard-shortcuts';

describe('configurable keyboard shortcuts (keyboardBindKey & excludes)', () => {
  it('matches default shortcuts for copy, cut, paste, selectAll, group, ungroup, z-order, and zoom', () => {
    expect(resolveShortcutAction({ key: 'c', ctrlKey: true })).toBe('copy');
    expect(resolveShortcutAction({ key: 'x', metaKey: true })).toBe('cut');
    expect(resolveShortcutAction({ key: 'v', ctrlKey: true })).toBe('paste');
    expect(resolveShortcutAction({ key: 'a', metaKey: true })).toBe('selectAll');
    expect(resolveShortcutAction({ key: 'g', ctrlKey: true })).toBe('group');
    expect(resolveShortcutAction({ key: 'g', ctrlKey: true, shiftKey: true })).toBe('ungroup');
    expect(resolveShortcutAction({ key: ']', ctrlKey: true })).toBe('bringForward');
    expect(resolveShortcutAction({ key: '[', ctrlKey: true })).toBe('sendBackward');
    expect(resolveShortcutAction({ key: '}', code: 'BracketRight', ctrlKey: true, shiftKey: true })).toBe(
      'bringToFront'
    );
    expect(resolveShortcutAction({ key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true })).toBe('sendToBack');
    expect(resolveShortcutAction({ key: '=', ctrlKey: true })).toBe('zoomIn');
    expect(resolveShortcutAction({ key: '+', ctrlKey: true, shiftKey: true })).toBe('zoomIn');
    expect(resolveShortcutAction({ key: '-', ctrlKey: true })).toBe('zoomOut');
    expect(resolveShortcutAction({ key: '0', ctrlKey: true })).toBe('zoomReset');
    expect(resolveShortcutAction({ key: '1', ctrlKey: true })).toBe('fitView');
  });

  it('applies keyboardBindKey overrides with precedence over defaults', () => {
    const custom = {
      fitView: 'f',
      delete: ['mod+backspace', 'd'],
    };
    expect(resolveShortcutAction({ key: 'f' }, custom)).toBe('fitView');
    expect(resolveShortcutAction({ key: '1', ctrlKey: true }, custom)).toBeNull();
    expect(resolveShortcutAction({ key: 'd' }, custom)).toBe('delete');
    expect(resolveShortcutAction({ key: 'Backspace', metaKey: true }, custom)).toBe('delete');
  });

  it('disables actions listed in excludes', () => {
    const excludes = ['delete', 'selectAll', 'zoomIn'];
    expect(resolveShortcutAction({ key: 'Delete' }, undefined, excludes)).toBeNull();
    expect(resolveShortcutAction({ key: 'a', ctrlKey: true }, undefined, excludes)).toBeNull();
    expect(resolveShortcutAction({ key: '=', ctrlKey: true }, undefined, excludes)).toBeNull();
    // Non-excluded shortcuts remain active
    expect(resolveShortcutAction({ key: 'c', ctrlKey: true }, undefined, excludes)).toBe('copy');

    const effective = getEffectiveBindings(undefined, excludes);
    expect(effective.delete).toBeUndefined();
    expect(effective.copy).toEqual(DEFAULT_SHORTCUT_BINDINGS.copy);
  });

  it('normalizes trailing plus and key aliases', () => {
    const parsed = normalizeKeyCombo('CmdOrCtrl++');
    expect(parsed.mod).toBe(true);
    expect(parsed.key).toBe('+');
    expect(matchesKeyCombo({ key: '+', metaKey: true, shiftKey: true }, 'mod++')).toBe(true);
  });

  it('matches both Tab and Shift+Tab for tab navigation', () => {
    expect(resolveShortcutAction({ key: 'Tab' })).toBe('tab');
    expect(resolveShortcutAction({ key: 'Tab', shiftKey: true })).toBe('tab');
  });

  it('disables individual actions when keyboardBindKey maps them to null', () => {
    expect(resolveShortcutAction({ key: 'Delete' }, { delete: null })).toBeNull();
    expect(getEffectiveBindings({ delete: null }).delete).toBeUndefined();
    expect(resolveShortcutAction({ key: 'c', ctrlKey: true }, { delete: null })).toBe('copy');
  });
});
