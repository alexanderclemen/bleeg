#!/bin/sh
# Everything from the Blood source: the WebAssembly engine, then the packages in js/dist and python, and the command line for any 64-bit Linux in cli/dist. Needs Blood 0.0.28 and clang with wasm-ld.
set -e; cd "$(dirname "$0")"
mkdir -p build
blood build wasm --target wasm32-unknown-unknown --emit cdylib --opt s -o build/engine.wasm
# Python measures days of recording, so speed counts there. A page has to load quickly, so size counts in JavaScript.
blood build wasm --target wasm32-unknown-unknown --emit cdylib --opt 3 -o python/src/bleeg/engine.wasm
# The whole command line, for the viewer.
blood build web --target wasm32-unknown-unknown --emit cdylib --opt s -o build/command.wasm
blood build tools -o build/tools
./build/tools pack js build/engine.wasm build/command.wasm
[ "$(uname -sm)" != "Linux x86_64" ] || BLOOD_CPU=generic blood build terminal -o cli/dist/bleeg-linux-x86_64
