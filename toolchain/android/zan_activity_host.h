/* NDK glue owns the window and input queue until its command callback returns.
 * All binding and dispatch run on the android_main thread. */
#ifndef ZAN_ACTIVITY_HOST_H
#define ZAN_ACTIVITY_HOST_H

#include "android_native_app_glue.h"

#define ZAN_ACTIVITY_API __attribute__((visibility("default")))

typedef void (*zan_activity_command)(int32_t, ANativeWindow *);
typedef int32_t (*zan_activity_input)(AInputEvent *);
static _Thread_local zan_activity_command zan_command_handler;
static _Thread_local zan_activity_input zan_input_handler;

static void zan_activity_on_command(struct android_app *app, int32_t command) {
    zan_command_handler(command, app->window);
}

static int32_t zan_activity_on_input(struct android_app *app, AInputEvent *event) {
    (void)app;
    return zan_input_handler(event);
}

ZAN_ACTIVITY_API ALooper *zan_android_bind(struct android_app *app,
        zan_activity_command command, zan_activity_input input) {
    zan_command_handler = command;
    zan_input_handler = input;
    app->onAppCmd = command ? zan_activity_on_command : NULL;
    app->onInputEvent = input ? zan_activity_on_input : NULL;
    /* Reopening a GUI in a running Activity may have no pending INIT_WINDOW. */
    if (command && app->window) command(APP_CMD_INIT_WINDOW, app->window);
    return app->looper;
}

ZAN_ACTIVITY_API const char *zan_android_files(struct android_app *app) {
    return app->activity->internalDataPath;
}

ZAN_ACTIVITY_API int zan_android_density(struct android_app *app) {
    return AConfiguration_getDensity(app->config);
}

ZAN_ACTIVITY_API int zan_android_poll(struct android_app *app, int timeout) {
    void *data = NULL;
    int ident = ALooper_pollOnce(timeout, NULL, NULL, &data);
    if ((ident == LOOPER_ID_MAIN || ident == LOOPER_ID_INPUT) && data) {
        struct android_poll_source *source = data;
        source->process(app, source);
    }
    return ident;
}

#endif
