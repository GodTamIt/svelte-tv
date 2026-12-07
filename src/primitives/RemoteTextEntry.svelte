<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { untrack } from "svelte";
  import Text from "../Text.svelte";
  import View from "../View.svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import { focusPath, suppressKeyUntilRelease } from "../core/focusManager.js";
  import FocusScope from "./FocusScope.svelte";
  import type { SceneAccessibility } from "./accessibility.svelte.js";

  interface Props {
    label: string;
    value?: string;
    mode?: "text" | "numeric";
    masked?: boolean;
    maxLength?: number;
    onSubmit: (value: string) => void;
    onCancel: () => void;
    accessibility?: SceneAccessibility;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    zIndex?: number;
  }

  let {
    label, value = "", mode = "text", masked = false, maxLength,
    onSubmit, onCancel, accessibility, x = 0, y = 0, width, height = 592, zIndex,
  }: Props = $props();

  const letters = ["1234567890-", "qwertyuiop@", "asdfghjkl.'", "zxcvbnm_,/+"];
  const punctuation = ["1234567890-", "!\"#$%&'()*+", ",./:;<=>?@[", "\\]^_`{|}~"];
  const digits = ["123", "456", "789", "0"];
  // Screen readers can omit punctuation or flatten letter case when reading a bare glyph.
  const characterNames: Partial<Record<string, string>> = {
    "!": "Exclamation mark", "\"": "Double quote", "#": "Number sign", "$": "Dollar sign",
    "%": "Percent sign", "&": "Ampersand", "'": "Apostrophe", "(": "Left parenthesis",
    ")": "Right parenthesis", "*": "Asterisk", "+": "Plus sign", ",": "Comma",
    "-": "Hyphen", ".": "Period", "/": "Slash", ":": "Colon", ";": "Semicolon",
    "<": "Less-than sign", "=": "Equals sign", ">": "Greater-than sign", "?": "Question mark",
    "@": "At sign", "[": "Left bracket", "\\": "Backslash", "]": "Right bracket",
    "^": "Caret symbol", "_": "Underscore", "`": "Backtick", "{": "Left brace",
    "|": "Vertical bar", "}": "Right brace", "~": "Tilde",
  };
  const editingKeys = [
    ["left", "Caret left"], ["right", "Caret right"], ["delete", "Delete"],
    ["cancel", "Cancel"], ["done", "Done"],
  ] as const;
  const layerKeys = [["shift", "Shift"], ["symbols", "Symbols"], ["space", "Space"]] as const;

  type Command = (typeof editingKeys | typeof layerKeys)[number][0];
  type Key = { id: string; label: string; character?: string; command?: Command;
    row: number; x: number; y: number; width: number; height: number };

  let draft = $state.raw(untrack(() => Array.from(value)));
  let caret = $state(untrack(() => draft.length));
  let shifted = $state(false);
  let symbols = $state(false);
  let finished = false;
  let typing = false;
  const keyNodes = new Map<string, ElementNode>();
  const focused = $derived(focusPath()[0]);

  const numeric = $derived(mode === "numeric");
  const limit = $derived(maxLength === undefined ? Infinity : Math.max(0, Math.floor(maxLength)));
  const atLimit = $derived(draft.length >= limit);
  const invalidDigits = $derived(numeric && draft.some((character) => !/^[0-9]$/.test(character)));
  const status = $derived(invalidDigits ? "Remove non-digit characters" : draft.length > limit
    ? "Remove characters to continue" : atLimit ? "Character limit reached" : "");

  const panelWidth = $derived(width ?? (numeric ? 720 : 1120));
  const zoom = $derived(Math.min(panelWidth / (numeric ? 720 : 1120), height / 592));
  const pad = $derived(26 * zoom);
  const gap = $derived(10 * zoom);
  const innerWidth = $derived(panelWidth - 2 * pad);
  const advance = $derived(32 * zoom);
  const previewCapacity = $derived(Math.max(1, Math.floor((innerWidth - 2 * pad) / advance)));
  const previewStart = $derived(Math.max(0,
    Math.min(draft.length - previewCapacity, caret - Math.floor(previewCapacity / 2))));
  // Clipping doesn't keep text out of renderer props.
  const preview = $derived(masked
    ? Array.from({ length: Math.min(previewCapacity, draft.length - previewStart) }, () => "")
    : draft.slice(previewStart, previewStart + previewCapacity));

  const rows = $derived.by((): Key[][] => {
    const characters = numeric ? digits : symbols ? punctuation : letters;
    const columns = numeric ? 3 : 11;
    const cell = (innerWidth - (columns - 1) * gap) / columns;
    const result: Key[][] = characters.map((line, row) => Array.from(line, (character, column) => {
      const glyph = !numeric && !symbols && shifted ? character.toUpperCase() : character;
      return {
        id: `${row}:${column}`, label: glyph, character: glyph, row,
        x: pad + (column + (numeric && line.length === 1 ? 1 : 0)) * (cell + gap),
        y: (194 + row * 76) * zoom, width: cell, height: 64 * zoom,
      };
    }));
    const commands = numeric ? editingKeys : [...layerKeys, ...editingKeys];
    const commandWidth = (innerWidth - (commands.length - 1) * gap) / commands.length;
    result.push(commands.map(([command, title], column) => ({
      id: command, label: title, command, row: characters.length,
      x: pad + column * (commandWidth + gap), y: 510 * zoom, width: commandWidth, height: 58 * zoom,
    })));
    return result;
  });

  function accessibleLabel(key: Key) {
    const char = key.character;
    if (char === undefined) return key.label;
    return characterNames[char] ?? (/^[A-Z]$/.test(char) ? `Uppercase ${char}` : char);
  }

  function disabled(key: Key) {
    if (key.character !== undefined || key.command === "space") return atLimit;
    if (key.command === "left" || key.command === "delete") return caret === 0;
    if (key.command === "right") return caret === draft.length;
    if (key.command === "done") return invalidDigits || draft.length > limit;
    return false;
  }

  function pressed(key: Key) {
    if (key.command === "shift") return shifted;
    if (key.command === "symbols") return symbols;
    return undefined;
  }

  function initialKey() {
    return keyNodes.get(numeric ? "0:0" : "1:0");
  }

  function focusInitialKey() {
    const node = initialKey();
    if (!node) return false;
    node.setFocus();
  }

  function move(key: Key, horizontal: number, vertical: number) {
    const row = rows[key.row + vertical];
    if (!row) return true;
    let next: Key | undefined;
    if (horizontal) {
      next = row[row.findIndex((other) => other.id === key.id) + horizontal];
    } else {
      const center = key.x + key.width / 2;
      let distance = Infinity;
      for (const other of row) {
        const delta = Math.abs(center - other.x - other.width / 2);
        if (delta < distance) {
          next = other;
          distance = delta;
        }
      }
    }
    if (next) keyNodes.get(next.id)?.setFocus();
    return true;
  }

  function finish() {
    finished = true;
    draft = [];
    caret = 0;
  }

  function cancel() {
    if (finished) return;
    finish();
    onCancel();
  }

  function insert(character: string) {
    if (atLimit || (numeric && !/^[0-9]$/.test(character))) return false;
    draft = [...draft.slice(0, caret), character, ...draft.slice(caret)];
    caret++;
    return true;
  }

  function erase() {
    if (caret === 0) return false;
    draft = [...draft.slice(0, caret - 1), ...draft.slice(caret)];
    caret--;
    return true;
  }

  function submit() {
    if (invalidDigits || draft.length > limit) return;
    const submitted = draft.join("");
    finish();
    onSubmit(submitted);
  }

  function activate(key: Key) {
    if (finished || disabled(key)) return;
    const character = key.character ?? (key.command === "space" ? " " : undefined);
    if (character !== undefined) {
      insert(character);
      return;
    }
    switch (key.command) {
      case "left": caret--; break;
      case "right": caret++; break;
      case "delete": erase(); break;
      case "shift": shifted = !shifted; break;
      case "symbols": symbols = !symbols; break;
      case "cancel": cancel(); break;
      case "done": submit(); break;
    }
  }

  function ignoreHardwareKey(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.defaultPrevented) return true;
    const target = (event.composedPath?.()[0] ?? event.target) as HTMLElement | null;
    const editable = target?.closest?.("[contenteditable]");
    return !!target?.isContentEditable || !!target?.closest?.("input, textarea, select")
      || (!!editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false");
  }

  function hardwareKey(event: KeyboardEvent, _target: ElementNode, _focused: ElementNode, mapped?: string) {
    if (finished || ignoreHardwareKey(event)) return;
    switch (mapped) {
      case "Left": case "Right": case "Up": case "Down":
        typing = false;
        return;
    }
    const { key, code } = event;
    // Android TV sends its Back key as Backspace without a physical key code.
    if (key === "Delete" || (key === "Backspace" && code === "Backspace")) {
      if (!draft.length) return;
      if (erase()) typing = true;
      return true;
    }
    if (key === "Enter" && typing) {
      if (!event.repeat) {
        suppressKeyUntilRelease(event);
        submit();
      }
      return true;
    }
    if (key && Array.from(key).length === 1 && !/[\u0000-\u001f\u007f-\u009f]/.test(key)) {
      if (insert(key)) typing = true;
      return true;
    }
  }

  function enter(event: KeyboardEvent, key: Key) {
    if (ignoreHardwareKey(event)) return;
    if (!event.repeat) {
      suppressKeyUntilRelease(event);
      activate(key);
    }
    return true;
  }

  const panel = 0x141923ff, readout = 0x090d14ff, tile = 0x252e3eff;
  const ink = 0xf7f9ffff, muted = 0xacbbd1ff, accent = 0xc7dbffff, activeInk = 0x10192aff;
</script>

<FocusScope {x} {y} {zIndex} width={panelWidth} {height} color={panel} initialFocus={initialKey}
  forwardFocus={focusInitialKey} onCaptureKey={hardwareKey} onDismiss={cancel}>
  <Text x={pad} y={22 * zoom} width={innerWidth * 0.68} height={52 * zoom}
    fontSize={36 * zoom} contain="both" maxLines={1} color={ink} text={label} skipFocus />
  <Text x={pad + innerWidth * 0.68} y={33 * zoom} width={innerWidth * 0.32} height={36 * zoom}
    fontSize={22 * zoom} contain="both" textAlign="right" color={muted}
    text={masked ? "Hidden entry" : numeric ? "Digits only" : "Text entry"} skipFocus />

  <View x={pad} y={83 * zoom} width={innerWidth} height={66 * zoom} color={readout} clipping skipFocus
    {@attach accessibility?.describe(() => ({ role: "textbox", label, masked, value: masked ? undefined : draft.join("") }))}>
    {#if !draft.length}
      <Text x={36 * zoom} y={16 * zoom} width={innerWidth - 48 * zoom} height={40 * zoom}
        fontSize={26 * zoom} color={muted} text={numeric ? "Enter digits" : "Enter text"} skipFocus />
    {/if}
    {#each preview as character, index (index)}
      {@const left = 16 * zoom + index * advance}
      {#if masked}
        <View x={left + 12 * zoom} y={29 * zoom} width={9 * zoom} height={9 * zoom} color={ink} skipFocus />
      {:else}
        <Text x={left} y={11 * zoom} width={advance} height={46 * zoom} fontSize={31 * zoom}
          contain="both" textAlign="center" color={ink} text={character} skipFocus />
      {/if}
    {/each}
    <View x={(14 * zoom) + (caret - previewStart) * advance} y={12 * zoom}
      width={3 * zoom} height={42 * zoom} color={accent} skipFocus />
  </View>

  <Text x={pad} y={158 * zoom} width={innerWidth} height={31 * zoom} fontSize={22 * zoom}
    color={muted} text={status || "OK selects   /   Back cancels"} skipFocus
    {@attach accessibility?.describe(() => ({ role: "status", label: "Text entry status", text: status }))} />

  {#each rows as row, index (index)}
    {#each row as key (key.id)}
      {@const hasFocus = focused !== undefined && focused === keyNodes.get(key.id)}
      {@const isPressed = pressed(key)}
      {@const isDisabled = disabled(key)}
      {@const rim = 3 * zoom}
      {@const fill = hasFocus ? accent : key.command === "done" && !isDisabled ? 0x374f79ff : isDisabled ? 0x1d2532ff : tile}
      <View x={key.x} y={key.y} width={key.width} height={key.height}
        color={hasFocus ? ink : isPressed ? accent : fill}
        ref={(node) => keyNodes.set(key.id, node)}
        onLeft={() => move(key, -1, 0)} onRight={() => move(key, 1, 0)}
        onUp={() => move(key, 0, -1)} onDown={() => move(key, 0, 1)}
        onEnter={(event) => enter(event, key)}
        {@attach accessibility?.describe(() => ({ role: "button", label: accessibleLabel(key),
          disabled: disabled(key), pressed: pressed(key), onActivate: () => activate(key) }))}>
        <View x={rim} y={rim} width={key.width - 2 * rim} height={key.height - 2 * rim} color={fill} skipFocus />
        <Text y={(key.command ? 16 : 11) * zoom} width={key.width} height={key.height}
          fontSize={(key.command ? 23 : 34) * zoom} contain="both" textAlign="center" maxLines={1}
          color={hasFocus ? activeInk : isDisabled ? muted : ink} text={key.label} skipFocus />
        {#if isPressed}
          <View x={key.width * 0.35} y={key.height - 9 * zoom} width={key.width * 0.3}
            height={3 * zoom} color={hasFocus ? activeInk : accent} skipFocus />
        {/if}
      </View>
    {/each}
  {/each}
</FocusScope>
