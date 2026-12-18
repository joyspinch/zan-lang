// zanc2 --emit-hap entry ability: shows pages/Index, whose XComponent loads libentry.so.
// libentry.so registers the NAPI module "entry" from its ELF .init_array when ArkUI dlopens
// it (Gui.Platform.Ohos.OhosHost.Boot), and starts Zan Main once the surface exists.
import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        console.error('zan: loadContent(pages/Index) failed: ' + JSON.stringify(err));
      }
    });
  }
}
