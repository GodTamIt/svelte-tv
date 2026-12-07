// SPDX-License-Identifier: Apache-2.0

import { createRenderer } from "sveltetv";
import App from "./App.svelte";

createRenderer({ appWidth: 1920, appHeight: 1080 }, "app").render(App);
