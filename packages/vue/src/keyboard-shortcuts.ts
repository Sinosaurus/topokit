export type TopoShortcutAction =
  | 'undo'
  | 'redo'
  | 'delete'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'selectAll'
  | 'group'
  | 'ungroup'
  | 'bringToFront'
  | 'sendToBack'
  | 'bringForward'
  | 'sendBackward'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'fitView'
  | 'escape'
  | 'tab'
  | 'enter'
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight';

export type KeyboardBindKeyMap = Partial<Record<TopoShortcutAction, string | readonly string[] | null>>;

export const DEFAULT_SHORTCUT_BINDINGS: Record<TopoShortcutAction, readonly string[]> = {
  undo: ['mod+z'],
  redo: ['mod+shift+z', 'mod+y'],
  delete: ['delete', 'backspace'],
  copy: ['mod+c'],
  cut: ['mod+x'],
  paste: ['mod+v'],
  selectAll: ['mod+a'],
  group: ['mod+g'],
  ungroup: ['mod+shift+g'],
  bringToFront: ['mod+shift+]'],
  sendToBack: ['mod+shift+['],
  bringForward: ['mod+]'],
  sendBackward: ['mod+['],
  zoomIn: ['mod+=', 'mod++'],
  zoomOut: ['mod+-'],
  zoomReset: ['mod+0'],
  fitView: ['mod+1'],
  escape: ['escape'],
  tab: ['tab', 'shift+tab'],
  enter: ['enter'],
  moveUp: ['arrowup', 'shift+arrowup'],
  moveDown: ['arrowdown', 'shift+arrowdown'],
  moveLeft: ['arrowleft', 'shift+arrowleft'],
  moveRight: ['arrowright', 'shift+arrowright'],
};

const ACTION_ORDER: readonly TopoShortcutAction[] = [
  'redo',
  'undo',
  'ungroup',
  'group',
  'copy',
  'cut',
  'paste',
  'selectAll',
  'bringToFront',
  'sendToBack',
  'bringForward',
  'sendBackward',
  'zoomIn',
  'zoomOut',
  'zoomReset',
  'fitView',
  'delete',
  'escape',
  'tab',
  'enter',
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
];

export interface NormalizedKeyCombo {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  del: 'delete',
  bs: 'backspace',
  return: 'enter',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  plus: '+',
  minus: '-',
  equal: '=',
  equals: '=',
  space: ' ',
  spacebar: ' ',
  bracketleft: '[',
  bracketright: ']',
};

function normalizeKeyToken(raw: string): string {
  const lowered = raw.trim().toLowerCase();
  return KEY_ALIASES[lowered] ?? lowered;
}

export function normalizeKeyCombo(combo: string): NormalizedKeyCombo {
  const result: NormalizedKeyCombo = {
    mod: false,
    ctrl: false,
    meta: false,
    shift: false,
    alt: false,
    key: '',
  };

  // Support trailing '+' key like "mod++" or "shift++"
  const trimmed = combo.trim();
  const tokens: string[] = [];
  let buf = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (ch === '+' && buf.length > 0) {
      tokens.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.length > 0) tokens.push(buf);

  for (const token of tokens) {
    const t = token.trim().toLowerCase();
    if (t === 'mod' || t === 'cmdorctrl' || t === 'commandorcontrol') {
      result.mod = true;
    } else if (t === 'ctrl' || t === 'control') {
      result.ctrl = true;
    } else if (t === 'meta' || t === 'cmd' || t === 'command') {
      result.meta = true;
    } else if (t === 'shift') {
      result.shift = true;
    } else if (t === 'alt' || t === 'option' || t === 'opt') {
      result.alt = true;
    } else {
      result.key = normalizeKeyToken(t);
    }
  }
  return result;
}

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

function eventKeyMatches(e: KeyEventLike, expectedKey: string): boolean {
  const actualKey = normalizeKeyToken(e.key);
  if (actualKey === expectedKey) return true;
  // Handle shifted bracket/symbol keys on standard keyboards (e.g. Shift+[ produces '{')
  if (expectedKey === '[' && (actualKey === '{' || e.code === 'BracketLeft')) return true;
  if (expectedKey === ']' && (actualKey === '}' || e.code === 'BracketRight')) return true;
  if (expectedKey === '=' && (actualKey === '+' || e.code === 'Equal')) return true;
  if (expectedKey === '+' && (actualKey === '=' || e.code === 'Equal' || e.code === 'NumpadAdd')) return true;
  if (expectedKey === '-' && (actualKey === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract')) return true;
  if (expectedKey === '0' && (e.code === 'Digit0' || e.code === 'Numpad0')) return true;
  if (expectedKey === '1' && (e.code === 'Digit1' || e.code === 'Numpad1')) return true;
  return false;
}

export function matchesKeyCombo(e: KeyEventLike, combo: string): boolean {
  const parsed = normalizeKeyCombo(combo);
  if (!parsed.key) return false;

  const hasCtrl = Boolean(e.ctrlKey);
  const hasMeta = Boolean(e.metaKey);
  const hasShift = Boolean(e.shiftKey);
  const hasAlt = Boolean(e.altKey);

  if (parsed.mod) {
    if (!hasCtrl && !hasMeta) return false;
  } else {
    if (parsed.ctrl !== hasCtrl) return false;
    if (parsed.meta !== hasMeta) return false;
  }

  // For '+' key (e.g. 'mod++'), keyboards often require Shift to produce '+'
  const allowImplicitShift = parsed.key === '+' && e.key === '+';
  if (!allowImplicitShift && parsed.shift !== hasShift) return false;
  if (parsed.alt !== hasAlt) return false;

  return eventKeyMatches(e, parsed.key);
}

export function getEffectiveBindings(
  keyboardBindKey?: KeyboardBindKeyMap,
  excludes?: readonly string[]
): Partial<Record<TopoShortcutAction, readonly string[]>> {
  const excludeSet = new Set((excludes ?? []).map((x) => x.trim()));
  const out: Partial<Record<TopoShortcutAction, readonly string[]>> = {};

  for (const action of ACTION_ORDER) {
    if (excludeSet.has(action)) continue;
    const custom = keyboardBindKey?.[action];
    if (custom === null) continue;
    if (custom !== undefined) {
      out[action] = Array.isArray(custom) ? custom : [custom];
    } else {
      out[action] = DEFAULT_SHORTCUT_BINDINGS[action];
    }
  }
  return out;
}

export function resolveShortcutAction(
  e: KeyEventLike,
  keyboardBindKey?: KeyboardBindKeyMap,
  excludes?: readonly string[]
): TopoShortcutAction | null {
  const bindings = getEffectiveBindings(keyboardBindKey, excludes);
  // Check custom overrides first so user rebindings win over default collisions
  const customActions: TopoShortcutAction[] = [];
  const defaultActions: TopoShortcutAction[] = [];
  for (const action of ACTION_ORDER) {
    if (!bindings[action]) continue;
    if (keyboardBindKey && keyboardBindKey[action] !== undefined) {
      customActions.push(action);
    } else {
      defaultActions.push(action);
    }
  }

  for (const action of [...customActions, ...defaultActions]) {
    const combos = bindings[action];
    if (!combos) continue;
    for (const combo of combos) {
      if (combo && matchesKeyCombo(e, combo)) {
        return action;
      }
    }
  }
  return null;
}
