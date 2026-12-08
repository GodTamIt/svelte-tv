// SPDX-License-Identifier: Apache-2.0

import { createRenderer } from "svelte-tv-native";
import App from "./App.svelte";

createRenderer({ appWidth: 1920, appHeight: 1080 }, "app").render(App);
