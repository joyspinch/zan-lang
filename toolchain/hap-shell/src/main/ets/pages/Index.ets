// Full-window native surface; libraryname 'entry' = libs/<abi>/libentry.so in the HAP.
@Entry
@Component
struct Index {
  build() {
    Stack() {
      XComponent({ id: 'zan_surface', type: XComponentType.SURFACE, libraryname: 'entry' })
        .width('100%')
        .height('100%')
        .focusable(true)
        .defaultFocus(true)
    }
    .width('100%')
    .height('100%')
  }
}
