#!/bin/sh
# Everything from the Blood source: the WebAssembly engine, then the packages in js/dist and python. Needs Blood 0.0.28 and clang with wasm-ld.
set -e; cd "$(dirname "$0")"
mkdir -p build
blood build wasm --target wasm32-unknown-unknown --emit cdylib --opt s -o build/engine.wasm
cp build/engine.wasm python/src/bleeg/engine.wasm
blood build tools -o build/tools
./build/tools pack js build/engine.wasm
