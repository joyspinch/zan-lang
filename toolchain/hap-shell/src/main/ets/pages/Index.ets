// Full-window native surface; libraryname 'entry' = libs/<abi>/libentry.so in the HAP.
// onLoad receives libentry.so's NAPI exports: registerFilePicker hands the native side
// (Gui.Platform.Ohos.OhosFilePicker) a callback that runs DocumentViewPicker for
// Gui.Dialogs.FileDialog; the result goes back through filePickerResult(code, paths, error)
// with code 0 ok / 1 cancel / 2 error.
import { picker, fileUri } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';

type PickerCallback = (kind: number, multiple: boolean, exts: string, name: string, initial: string) => void;

interface ZanNative {
  registerFilePicker?: (cb: PickerCallback) => void;
  filePickerResult?: (code: number, paths: string[], error: string) => void;
}

function suffixes(exts: string): string[] {
  return exts.length > 0 ? exts.split(',').map((e: string) => '.' + e) : [];
}

function report(z: ZanNative, uris: string[] | undefined): void {
  if (!z.filePickerResult) {
    return;
  }
  if (!uris || uris.length === 0) {
    z.filePickerResult(1, [], '');
    return;
  }
  const paths: string[] = uris.map((u: string) => new fileUri.FileUri(u).path);
  z.filePickerResult(0, paths, '');
}

function fail(z: ZanNative, e: BusinessError): void {
  if (z.filePickerResult) {
    z.filePickerResult(2, [], 'DocumentViewPicker: ' + e.code + ' ' + e.message);
  }
}

function runPicker(ctx: common.Context, z: ZanNative, kind: number, multiple: boolean, exts: string,
                   name: string, initial: string): void {
  const dvp = new picker.DocumentViewPicker(ctx);
  if (kind === 1) {
    const opt = new picker.DocumentSaveOptions();
    if (name.length > 0) {
      opt.newFileNames = [name];
    }
    const sfx = suffixes(exts);
    if (sfx.length > 0) {
      opt.fileSuffixChoices = sfx;
    }
    if (initial.length > 0) {
      opt.defaultFilePathUri = initial;
    }
    dvp.save(opt).then((uris: string[]) => report(z, uris)).catch((e: BusinessError) => fail(z, e));
    return;
  }
  const opt = new picker.DocumentSelectOptions();
  opt.maxSelectNumber = multiple ? 500 : 1;
  if (kind === 2) {
    opt.selectMode = picker.DocumentSelectMode.FOLDER;
  } else {
    const sfx = suffixes(exts);
    if (sfx.length > 0) {
      opt.fileSuffixFilters = [sfx.join(',')];
    }
  }
  if (initial.length > 0) {
    opt.defaultFilePathUri = initial;
  }
  dvp.select(opt).then((uris: string[]) => report(z, uris)).catch((e: BusinessError) => fail(z, e));
}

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
        .onLoad((exports?: object) => {
          const z = exports as ZanNative;
          const ctx = getContext(this) as common.Context;
          if (z && z.registerFilePicker) {
            z.registerFilePicker((kind: number, multiple: boolean, exts: string, name: string, initial: string) =>
              runPicker(ctx, z, kind, multiple, exts, name, initial));
          }
        })
    }
    .width('100%')
    .height('100%')
  }
}
