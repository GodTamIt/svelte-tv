// SPDX-License-Identifier: BSD-2-Clause

import type { NativeScriptConfig } from '@nativescript/core';

export default {
  id: 'dev.sveltetv.gallery',
  projectName: 'SvelteTVGallery',
  appPath: 'app',
  appResourcesPath: 'App_Resources',
  bundler: 'webpack',
  cli: { packageManager: 'npm' },
} satisfies NativeScriptConfig;
