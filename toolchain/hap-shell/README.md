# hap-shell — ArkTS entry ability for `zanc2 --emit-hap`

`zanc2 --target ohos-arm64 --emit-hap app.hap` writes everything in a HAP natively
(`libs/<abi>/libentry.so`, `module.json`, `pack.info`, `resources.index`, icons,
`resources/base/profile/main_pages.json`, `resources/rawfile/`) except the ArkTS
bytecode `ets/modules.abc`. That file is the compiled form of `src/main/ets/`
(EntryAbility + `pages/Index` hosting an `XComponent` with `libraryname: 'entry'`)
and can only be produced by the OpenHarmony toolchain (es2abc / ArkTS compiler).

The bytecode does not depend on the Zan program, so it is built once and reused:

1. In DevEco Studio create an empty "Native C++" stage-model project, module `entry`,
   API 12, and replace `entry/src/main/ets/` with `src/main/ets/` from here
   (delete the template's `cpp/` directory and its `externalNativeOptions`).
2. Build the HAP (`hvigorw assembleHap`), unzip it and copy `ets/modules.abc`
   to `toolchain/hap-shell/ets/modules.abc` (or a directory named by `ZAN_HAP_SHELL`).

zanc2 looks for `ets/modules.abc` under `$ZAN_HAP_SHELL`, `hap-shell/` next to the
compiler, `../toolchain/hap-shell`, `../../toolchain/hap-shell`, `build/hap-shell`,
`toolchain/hap-shell`. Without it the HAP is still written (layout complete) and a
K0003 warning says the entry ability is missing.

Signing is not native: set `ZAN_OHOS_HAP_SIGN_TOOL` (hap-sign-tool.jar) plus
`ZAN_OHOS_KEYSTORE`, `ZAN_OHOS_KEYSTORE_PASS`, `ZAN_OHOS_KEY_ALIAS`,
`ZAN_OHOS_APP_CERT`, `ZAN_OHOS_PROFILE` (optional `ZAN_OHOS_KEY_PASS`,
`ZAN_OHOS_SIGN_ALG`); see docs/ZANC_CLI.md.
