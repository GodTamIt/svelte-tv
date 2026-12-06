# SPDX-License-Identifier: BSD-2-Clause

{
  description = "svelte-tv - Svelte 5 scene and focus primitives for television apps";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # Unstable dropped Intel macOS in 26.11.
    nixpkgs-darwin.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    nixpkgs,
    nixpkgs-darwin,
    flake-utils,
    ...
  }:
    flake-utils.lib.eachSystem ["x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin"] (
      system: let
        pkgs = import (if system == "x86_64-darwin" then nixpkgs-darwin else nixpkgs) {inherit system;};
      in {
        devShells.default = pkgs.mkShell {
          packages = with pkgs; [nodejs_24 just];
        };
      }
    );
}
