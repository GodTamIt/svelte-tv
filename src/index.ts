// SPDX-License-Identifier: Apache-2.0

export * from "./core/index.js";
export { activeElement, setActiveElement } from "./core/activeElement.js";
export { useFocusManager, focusPath, setActiveElementCore } from "./core/focusManager.js";
export * from "./mount.js";
export * from "./utils.js";
export { scheduleTask, setTasksEnabled, clearTasks } from "./tasks.js";
export { default as View } from "./View.svelte";
export { default as Text } from "./Text.svelte";
export type { ViewProps, TextComponentProps } from "./elements.js";
export * from "./navigation/index.js";
export { defineVector, VectorOp, type PathVectorData, type SvgVectorData, type VectorData, type VectorPath } from "./vector.js";
