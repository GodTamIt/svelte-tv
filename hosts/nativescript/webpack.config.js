// SPDX-License-Identifier: Apache-2.0

const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const webpack = require("@nativescript/webpack");

const dist = resolve(__dirname, "../../dist/native");
const scene = resolve(dist, "gallery.cjs");

module.exports = (env) => {
  if (!existsSync(scene)) throw new Error("Run npm run scene before invoking NativeScript");
  webpack.init(env);
  webpack.Utils.addCopyRule({ from: resolve(dist, "fonts"), to: "fonts" });
  webpack.Utils.addCopyRule({ from: resolve(dist, "notices"), to: "notices" });
  webpack.chainWebpack((config) => {
    config.resolve.alias.set("gallery-scene$", scene);
  });
  return webpack.resolveConfig();
};
