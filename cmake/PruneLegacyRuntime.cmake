# copy_directory leaves removed files in incremental builds. Limit pruning to the
# retired runtime names in known output sysroots. Keep host glue and system CRTs.
if(NOT EXISTS "${CMAKE_BINARY_DIR}/CMakeCache.txt")
    message(FATAL_ERROR "Run this script from the configured Zan build directory")
endif()
foreach(sub linux-musl linux-arm64 linux-riscv64 android-x64 android-arm64
            win-x64 win-arm64 ohos-x64 ohos-arm64 macos/x64 macos/arm64 ios/arm64 wasm32)
    if(NOT EXISTS "${CMAKE_BINARY_DIR}/${sub}")
        continue()
    endif()
    file(REAL_PATH "${CMAKE_BINARY_DIR}/${sub}" dir)
    if(NOT dir STREQUAL "${CMAKE_BINARY_DIR}/${sub}")
        message(FATAL_ERROR "Refusing redirected sysroot: ${sub}")
    endif()
    foreach(name libzancrypto.a zan_crypto.o zan_embed_api.o zan_inflate.o zanrt_crash.o
                 zanrt_decimal.o zanrt_file.o zanrt_io.o zanrt_io_mt.o zanrt_mem.o
                 zanrt_sync.o zanrt_syncw.o zanrt_timer.o zanrt_wasm.o zanrt_io_trace.o
                 zanrt_gui.o zanrt_game.o zanrt_image.o zanrt_video.o zanrt_audio.o)
        if(EXISTS "${dir}/${name}")
            file(REMOVE "${dir}/${name}")
        endif()
    endforeach()
endforeach()
