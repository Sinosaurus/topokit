import { describe, expect, it } from 'vitest';
import { resolveElementStyle, resolveTheme, StateBit } from '@nova-cbb/topo-core';
import type { StyleSheetData, ThemeDefinition } from '@nova-cbb/topo-core';

const LIGHT_THEME: ThemeDefinition = {
  id: 'light',
  name: 'Light',
  colorScheme: 'light',
  primitives: { white: '#FFFFFF', bg: '#F5F7FA', red: '#E53935', blue: '#1677FF' },
  semantic: {
    'color.canvas.bg': { ref: 'bg' },
    'color.node.surface': { ref: 'white' },
    'color.level.critical': { ref: 'red' },
    'color.categorical.2': { ref: 'blue' },
    'color.state.selected': { ref: 'blue' },
  },
};

const DARK_THEME: ThemeDefinition = {
  id: 'dark',
  name: 'Dark',
  colorScheme: 'dark',
  primitives: { bg: '#0B101B', surface: '#151E30', red: '#FF5252', cyan: '#00E5FF' },
  semantic: {
    'color.canvas.bg': { ref: 'bg' },
    'color.node.surface': { ref: 'surface' },
    'color.level.critical': { ref: 'red' },
    'color.categorical.2': { ref: 'cyan' },
    'color.state.selected': { ref: 'cyan' },
  },
};

describe('Theme & 8-Layer Style Resolution (T-THEME-01~03 / INV-THEME-04)', () => {
  it('T-THEME-01: merges encoding + inherited group class + manual override per-property and preserves state modifier on theme flip', () => {
    const sheet: StyleSheetData = {
      classes: [
        {
          id: 'cls-group',
          name: 'Group Tint',
          appliesTo: ['group', 'node'],
          inherit: true,
          props: { fill: { token: 'color.categorical.2' } },
        },
      ],
      encodings: [
        {
          id: 'enc-crit',
          appliesTo: 'node',
          priority: 10,
          channels: {
            stroke: {
              kind: 'categorical',
              path: 'attrs.severity',
              mapping: { critical: { token: 'color.level.critical' } },
            },
          },
        },
      ],
      classAssignments: {},
      overrides: { 'n-1': { strokeWidth: { literal: 4 } } },
    };

    const resolvedDark = resolveTheme(DARK_THEME);
    const style = resolveElementStyle({
      elementId: 'n-1',
      kind: 'node',
      templateDefaults: { fill: { token: 'color.node.surface' }, strokeWidth: { literal: 1 } },
      styleSheet: sheet,
      attrs: { severity: 'critical' },
      ancestorGroupClasses: ['cls-group'],
      stateBits: StateBit.Selected,
      theme: resolvedDark,
      overridePolicy: 'keep',
    });

    expect(style.props.fill).toBe('#00E5FF');
    expect(style.props.stroke).toBe('#FF5252');
    expect(style.props.strokeWidth).toBe(4);
    expect(style.modifiers).toContain('selected');
  });

  it('T-THEME-03: rejects custom theme containing Metric tokens (V-11)', () => {
    const badTheme = {
      ...LIGHT_THEME,
      id: 'bad-theme',
      component: { 'node.card.width': 200 },
    } as ThemeDefinition;

    expect(() => resolveTheme(badTheme)).toThrow(/E_THEME_INVALID/);
  });
});

import { contrastRatioHex } from '@nova-cbb/topo-core';

describe('P1-4: T-THEME-02 Auto-Contrast, When Filter & Sequential Channel', () => {
  it('T-THEME-02: auto-contrast lifts dark literal color on dark theme to >= 3:1 contrast without mutating StyleSheetData', () => {
    const sheet: StyleSheetData = {
      classes: [],
      encodings: [],
      classAssignments: {},
      overrides: { 'n-dark': { fill: { literal: '#111111' } } },
    };

    const resolvedDark = resolveTheme(DARK_THEME);
    const style = resolveElementStyle({
      elementId: 'n-dark',
      kind: 'node',
      templateDefaults: {},
      styleSheet: sheet,
      attrs: {},
      ancestorGroupClasses: [],
      stateBits: 0,
      theme: resolvedDark,
      overridePolicy: 'auto-contrast',
    });

    const outHex = String(style.props.fill);
    expect(contrastRatioHex(outHex, '#0B101B')).toBeGreaterThanOrEqual(3.0);
    // Original persisted override remains untouched
    expect(sheet.overrides['n-dark']?.fill).toEqual({ literal: '#111111' });
  });

  it('respects EncodingRule.when guard and sequential token mapping', () => {
    const themeWithSeq = resolveTheme({
      ...DARK_THEME,
      semantic: {
        ...DARK_THEME.semantic,
        'color.sequential.0': '#1677FF',
        'color.sequential.1': '#FAAD14',
        'color.sequential.2': '#FF4D4F',
      },
    });

    const sheet: StyleSheetData = {
      classes: [],
      encodings: [
        {
          id: 'enc-seq',
          appliesTo: 'node',
          when: { op: 'eq', path: 'attrs.monitored', value: true },
          priority: 5,
          channels: {
            fill: {
              kind: 'sequential',
              path: 'attrs.load',
              domain: [0, 100],
              tokens: ['color.sequential.0', 'color.sequential.1', 'color.sequential.2'],
              clamp: true,
            },
          },
        },
      ],
      classAssignments: {},
      overrides: {},
    };

    const hitMonitored = resolveElementStyle({
      elementId: 'n-m',
      kind: 'node',
      templateDefaults: { fill: { token: 'color.node.surface' } },
      styleSheet: sheet,
      attrs: { monitored: true, load: 98 },
      ancestorGroupClasses: [],
      stateBits: 0,
      theme: themeWithSeq,
      overridePolicy: 'keep',
    });
    expect(hitMonitored.props.fill).toBe('#FF4D4F');

    const unmonitored = resolveElementStyle({
      elementId: 'n-u',
      kind: 'node',
      templateDefaults: { fill: { token: 'color.node.surface' } },
      styleSheet: sheet,
      attrs: { monitored: false, load: 98 },
      ancestorGroupClasses: [],
      stateBits: 0,
      theme: themeWithSeq,
      overridePolicy: 'keep',
    });
    expect(unmonitored.props.fill).toBe('#151E30');
  });
});
