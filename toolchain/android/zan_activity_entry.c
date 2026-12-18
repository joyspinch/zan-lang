#include "android_native_app_glue.h"
#include "zan_activity_host.h"

/* The Zan driver emits this C entry for Main. A custom android_main can be
 * linked without a Zan Main, so this reference must also be weak. */
extern int main(int argc, char **argv) __attribute__((weak));
extern void zan_dispatch_init(void) __attribute__((weak));

static _Thread_local struct android_app *current_app;

__attribute__((visibility("default"))) void *zan_android_current_app(void) {
    return current_app;
}

__attribute__((weak, visibility("default")))
void android_main(struct android_app *app) {
    static char program[] = "zan";
    static char *argv[] = {program, NULL};

    current_app = app;
    /* A relaunched Activity can enter on a new thread in the same process. */
    if (zan_dispatch_init != NULL)
        zan_dispatch_init();
    if (main != NULL)
        main(1, argv);
    current_app = NULL;

    /* NativeActivity callbacks wait for glue acknowledgments on this thread.
     * Keep processing them until destruction, after detaching Zan callbacks. */
    zan_android_bind(app, NULL, NULL);
    if (!app->destroyRequested) {
        ANativeActivity_finish(app->activity);
        while (!app->destroyRequested)
            zan_android_poll(app, -1);
    }
}
