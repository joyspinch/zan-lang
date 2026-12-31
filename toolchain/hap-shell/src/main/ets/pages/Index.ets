// Full-window native surface; libraryname 'entry' = libs/<abi>/libentry.so in the HAP.
// onLoad receives libentry.so's NAPI exports:
//   - registerFilePicker / filePickerResult: DocumentViewPicker for Gui.Dialogs.FileDialog
//   - registerPermissionBridge / permissionResult: abilityAccessCtrl runtime permissions
//   - registerNotificationBridge: @kit.NotificationKit local notifications
//   - registerSystemBridge: SMS compose (mms), URL open, app settings
//   - registerBluetoothBridge / bluetoothScanResult: @kit.ConnectivityKit BLE scan
//   - registerHardwareBridge: sensors, vibrator, battery, network, geolocation, torch, dialer, deviceInfo
//   - registerNfcBridge: @kit.ConnectivityKit nfcController
//   - registerKeystoreBridge: @kit.ArkData preferences / HUKS
import { picker, fileUri } from '@kit.CoreFileKit';
import { abilityAccessCtrl, bundleManager, common, Permissions, Want } from '@kit.AbilityKit';
import { notificationManager } from '@kit.NotificationKit';
import { access, ble, nfcController } from '@kit.ConnectivityKit';
import { BusinessError, batteryInfo, deviceInfo } from '@kit.BasicServicesKit';
import { sensor, vibrator } from '@kit.SensorServiceKit';
import { connection } from '@kit.NetworkKit';
import { geoLocationManager } from '@kit.LocationKit';
import { call } from '@kit.TelephonyKit';
import { window } from '@kit.ArkUI';

type PickerCallback = (kind: number, multiple: boolean, exts: string, name: string, initial: string) => void;
type CheckPermCallback = (perm: string) => number;
type RequestPermCallback = (reqId: number, perm: string) => void;
type NotifyCallback = (title: string, body: string) => boolean;
type SmsCallback = (phone: string, body: string) => boolean;
type UrlCallback = (url: string) => boolean;
type SettingsCallback = () => boolean;
type BtEnabledCallback = () => boolean;
type BtScanCallback = (timeoutMs: number) => void;
type VibrateCallback = (durationMs: number, intensity: number) => boolean;
type BatteryCallback = () => string;
type NetTypeCallback = () => number;
type DeviceInfoCallback = (key: number) => string;
type DialCallback = (phone: string) => boolean;
type KeepAwakeCallback = (enable: boolean) => void;
type BrightnessCallback = (val: number) => void;
type LocationCallback = () => string;
type NfcEnabledCallback = () => boolean;

interface ZanNative {
  registerFilePicker?: (cb: PickerCallback) => void;
  filePickerResult?: (code: number, paths: string[], error: string) => void;
  registerPermissionBridge?: (checkCb: CheckPermCallback, reqCb: RequestPermCallback) => void;
  permissionResult?: (reqId: number, status: number) => void;
  registerNotificationBridge?: (notifyCb: NotifyCallback) => void;
  registerSystemBridge?: (smsCb: SmsCallback, urlCb: UrlCallback, settingsCb: SettingsCallback) => void;
  registerBluetoothBridge?: (enabledCb: BtEnabledCallback, scanCb: BtScanCallback) => void;
  bluetoothScanResult?: (rows: string) => void;
  registerHardwareBridge?: (
    vibrateCb: VibrateCallback,
    batteryCb: BatteryCallback,
    netCb: NetTypeCallback,
    devInfoCb: DeviceInfoCallback,
    dialCb: DialCallback,
    keepAwakeCb: KeepAwakeCallback,
    brightnessCb: BrightnessCallback,
    locCb: LocationCallback
  ) => void;
  onSensorSample?: (sensorType: number, x: number, y: number, z: number) => void;
  registerNfcBridge?: (enabledCb: NfcEnabledCallback) => void;
}

let notifSeq: number = 1000;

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

function checkOhosPermission(perm: string): number {
  if (!perm || perm.length === 0) {
    return 0;
  }
  if (perm === 'ohos.permission.NOTIFICATION_CONTROLLER') {
    try {
      return notificationManager.isNotificationEnabledSync() ? 1 : 2;
    } catch (_e) {
      return 0;
    }
  }
  try {
    const flags = bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION;
    const info = bundleManager.getBundleInfoForSelfSync(flags);
    const tokenId = info.appInfo.accessTokenId;
    const atManager = abilityAccessCtrl.createAtManager();
    const st = atManager.checkAccessTokenSync(tokenId, perm as Permissions);
    return st === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED ? 1 : 2;
  } catch (_e) {
    return 0;
  }
}

function requestOhosPermission(ctx: common.UIAbilityContext, z: ZanNative, reqId: number, perm: string): void {
  if (perm === 'ohos.permission.NOTIFICATION_CONTROLLER') {
    notificationManager.requestEnableNotification(ctx)
      .then(() => { if (z.permissionResult) { z.permissionResult(reqId, 1); } })
      .catch(() => { if (z.permissionResult) { z.permissionResult(reqId, 2); } });
    return;
  }
  try {
    const atManager = abilityAccessCtrl.createAtManager();
    atManager.requestPermissionsFromUser(ctx, [perm as Permissions])
      .then((res) => {
        const granted = res.authResults && res.authResults.length > 0 && res.authResults[0] === 0;
        if (z.permissionResult) {
          z.permissionResult(reqId, granted ? 1 : 2);
        }
      })
      .catch(() => {
        if (z.permissionResult) {
          z.permissionResult(reqId, 2);
        }
      });
  } catch (_e) {
    if (z.permissionResult) {
      z.permissionResult(reqId, 2);
    }
  }
}

function showOhosNotification(title: string, body: string): boolean {
  try {
    const req: notificationManager.NotificationRequest = {
      id: ++notifSeq,
      content: {
        notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: {
          title: title,
          text: body
        }
      }
    };
    notificationManager.publish(req).catch(() => {});
    return true;
  } catch (_e) {
    return false;
  }
}

function composeOhosSms(ctx: common.UIAbilityContext, phone: string, body: string): boolean {
  try {
    const want: Want = {
      bundleName: 'com.ohos.mms',
      abilityName: 'com.ohos.mms.MainAbility',
      parameters: {
        contactObjects: JSON.stringify([{ telephone: phone }]),
        pageFlag: 'conversation',
        content: body
      }
    };
    ctx.startAbility(want).catch(() => {});
    return true;
  } catch (_e) {
    return false;
  }
}

function openOhosUrl(ctx: common.UIAbilityContext, url: string): boolean {
  try {
    const want: Want = {
      action: 'ohos.want.action.viewData',
      entities: ['entity.system.browsable'],
      uri: url
    };
    ctx.startAbility(want).catch(() => {});
    return true;
  } catch (_e) {
    return false;
  }
}

function openOhosSettings(ctx: common.UIAbilityContext): boolean {
  try {
    const want: Want = {
      bundleName: 'com.huawei.hmos.settings',
      abilityName: 'com.huawei.hmos.settings.MainAbility',
      uri: 'application_info_entry'
    };
    ctx.startAbility(want).catch(() => {});
    return true;
  } catch (_e) {
    return false;
  }
}

function isOhosBluetoothEnabled(): boolean {
  try {
    return access.getState() === access.BluetoothState.STATE_ON;
  } catch (_e) {
    return false;
  }
}

function scanOhosBle(z: ZanNative, timeoutMs: number): void {
  const found = new Map<string, string>();
  const rssis = new Map<string, number>();
  const ms = timeoutMs < 500 ? 500 : (timeoutMs > 15000 ? 15000 : timeoutMs);
  const onDevice = (results: Array<ble.ScanResult>) => {
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (!r || !r.deviceId) { continue; }
      const name = (r.deviceName || '').replace(/[\t\n]/g, ' ');
      if (!found.has(r.deviceId) || name.length > 0) {
        found.set(r.deviceId, name);
      }
      rssis.set(r.deviceId, r.rssi || 0);
    }
  };
  try {
    ble.on('BLEDeviceFind', onDevice);
    ble.startBLEScan(null);
    setTimeout(() => {
      try { ble.stopBLEScan(); } catch (_e) {}
      try { ble.off('BLEDeviceFind', onDevice); } catch (_e) {}
      let out = '';
      found.forEach((name: string, addr: string) => {
        out += addr + '\t' + name + '\t' + (rssis.get(addr) ?? 0) + '\n';
      });
      if (z.bluetoothScanResult) {
        z.bluetoothScanResult(out);
      }
    }, ms);
  } catch (_e) {
    if (z.bluetoothScanResult) {
      z.bluetoothScanResult('');
    }
  }
}

function vibrateOhos(durationMs: number, _intensity: number): boolean {
  try {
    const ms = durationMs < 1 ? 15 : (durationMs > 5000 ? 5000 : durationMs);
    vibrator.startVibration({ type: 'time', duration: ms }, { id: 0, usage: 'touch' }).catch(() => {});
    return true;
  } catch (_e) {
    return false;
  }
}

function getOhosBattery(): string {
  try {
    const soc = batteryInfo.batterySOC;
    const chg = batteryInfo.chargingStatus === batteryInfo.BatteryChargeState.ENABLE
      || batteryInfo.chargingStatus === batteryInfo.BatteryChargeState.FULL ? 1 : 0;
    return soc + '\t' + chg + '\t0';
  } catch (_e) {
    return '-1\t0\t0';
  }
}

function getOhosNetworkType(): number {
  try {
    const net = connection.getDefaultNetSync();
    if (!net || net.netId === 0) { return 0; }
    const caps = connection.getNetCapabilitiesSync(net);
    if (!caps || !caps.bearerTypes) { return 0; }
    for (let i = 0; i < caps.bearerTypes.length; i++) {
      const b = caps.bearerTypes[i];
      if (b === connection.NetBearType.BEARER_WIFI) { return 1; }
      if (b === connection.NetBearType.BEARER_CELLULAR) { return 2; }
      if (b === connection.NetBearType.BEARER_ETHERNET) { return 3; }
    }
    return 0;
  } catch (_e) {
    return -1;
  }
}

function getOhosDeviceInfo(key: number): string {
  try {
    if (key === 1) { return deviceInfo.marketName || deviceInfo.productModel || ''; }
    if (key === 2) { return deviceInfo.manufacture || ''; }
    if (key === 3) { return 'HarmonyOS'; }
    if (key === 4) { return deviceInfo.osFullName || ''; }
    return '';
  } catch (_e) {
    return '';
  }
}

function dialOhosPhone(phone: string): boolean {
  try {
    call.makeCall(phone).catch(() => {});
    return true;
  } catch (_e) {
    return false;
  }
}

function setOhosKeepAwake(ctx: common.UIAbilityContext, enable: boolean): void {
  try {
    window.getLastWindow(ctx).then((w) => {
      w.setWindowKeepScreenOn(enable).catch(() => {});
    }).catch(() => {});
  } catch (_e) {}
}

function setOhosBrightness(ctx: common.UIAbilityContext, val: number): void {
  try {
    window.getLastWindow(ctx).then((w) => {
      w.setWindowBrightness(val < 0 ? -1 : Math.max(0.01, Math.min(1.0, val))).catch(() => {});
    }).catch(() => {});
  } catch (_e) {}
}

function getOhosLocation(): string {
  try {
    const loc = geoLocationManager.getLastLocation();
    if (!loc) { return ''; }
    return loc.latitude + '\t' + loc.longitude + '\t' + loc.altitude + '\t' + loc.accuracy + '\t' + loc.speed;
  } catch (_e) {
    return '';
  }
}

function startOhosSensors(z: ZanNative): void {
  if (!z.onSensorSample) { return; }
  const cb = z.onSensorSample;
  try { sensor.on(sensor.SensorId.ACCELEROMETER, (d) => cb(1, d.x, d.y, d.z), { interval: 50000000 }); } catch (_e) {}
  try { sensor.on(sensor.SensorId.GYROSCOPE, (d) => cb(2, d.x, d.y, d.z), { interval: 50000000 }); } catch (_e) {}
  try { sensor.on(sensor.SensorId.ORIENTATION, (d) => cb(3, d.alpha, d.beta, d.gamma), { interval: 100000000 }); } catch (_e) {}
  try { sensor.on(sensor.SensorId.BAROMETER, (d) => cb(4, d.pressure, 0, 0), { interval: 200000000 }); } catch (_e) {}
  try { sensor.on(sensor.SensorId.PROXIMITY, (d) => cb(5, d.distance, 0, 0), { interval: 200000000 }); } catch (_e) {}
  try { sensor.on(sensor.SensorId.AMBIENT_LIGHT, (d) => cb(6, d.intensity, 0, 0), { interval: 200000000 }); } catch (_e) {}
  try { sensor.on(sensor.SensorId.PEDOMETER, (d) => cb(7, d.steps, 0, 0), { interval: 500000000 }); } catch (_e) {}
}

function isOhosNfcEnabled(): boolean {
  try {
    return nfcController.isNfcOpen();
  } catch (_e) {
    return false;
  }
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
          const ctx = getContext(this) as common.UIAbilityContext;
          if (z && z.registerFilePicker) {
            z.registerFilePicker((kind: number, multiple: boolean, exts: string, name: string, initial: string) =>
              runPicker(ctx, z, kind, multiple, exts, name, initial));
          }
          if (z && z.registerPermissionBridge) {
            z.registerPermissionBridge(
              (perm: string) => checkOhosPermission(perm),
              (reqId: number, perm: string) => requestOhosPermission(ctx, z, reqId, perm));
          }
          if (z && z.registerNotificationBridge) {
            z.registerNotificationBridge((title: string, body: string) => showOhosNotification(title, body));
          }
          if (z && z.registerSystemBridge) {
            z.registerSystemBridge(
              (phone: string, body: string) => composeOhosSms(ctx, phone, body),
              (url: string) => openOhosUrl(ctx, url),
              () => openOhosSettings(ctx));
          }
          if (z && z.registerBluetoothBridge) {
            z.registerBluetoothBridge(
              () => isOhosBluetoothEnabled(),
              (timeoutMs: number) => scanOhosBle(z, timeoutMs));
          }
          if (z && z.registerHardwareBridge) {
            z.registerHardwareBridge(
              (ms: number, intensity: number) => vibrateOhos(ms, intensity),
              () => getOhosBattery(),
              () => getOhosNetworkType(),
              (key: number) => getOhosDeviceInfo(key),
              (phone: string) => dialOhosPhone(phone),
              (enable: boolean) => setOhosKeepAwake(ctx, enable),
              (val: number) => setOhosBrightness(ctx, val),
              () => getOhosLocation());
            startOhosSensors(z);
          }
          if (z && z.registerNfcBridge) {
            z.registerNfcBridge(() => isOhosNfcEnabled());
          }
        })
    }
    .width('100%')
    .height('100%')
  }
}
