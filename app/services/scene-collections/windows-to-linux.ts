import path from 'path';
import { OS } from 'util/operating-systems';
import type { TSourceType } from 'services/sources';

/**
 * What the user should know about a converted collection. All lists contain source names.
 */
export interface ILinuxConversionReport {
  /** Sources that need a device or window to be selected again */
  needSelection: string[];
  /** Sources and filters that have no Linux version */
  removed: string[];
}

interface ILinuxSupport {
  sources: string[];
  filters: string[];
}

interface ILinuxSource {
  type: TSourceType;
  settings: Dictionary<any>;
  needsSelection?: boolean;
}

const DISPLAY_CAPTURE: TSourceType = 'xshm_input';
const WINDOW_CAPTURE: TSourceType = 'xcomposite_input';

function captureDisplay(index: unknown, showCursor = true): ILinuxSource {
  const screen = Number(index);
  return {
    type: DISPLAY_CAPTURE,
    settings: { screen: Number.isInteger(screen) ? screen : 0, show_cursor: showCursor },
  };
}

function convertAudio(type: TSourceType, settings: Dictionary<any>): ILinuxSource {
  const usesDefault = !settings.device_id || settings.device_id === 'default';
  return { type, settings: { device_id: 'default' }, needsSelection: !usesDefault };
}

function convertWebcam(settings: Dictionary<any>): ILinuxSource {
  const linuxSettings: Dictionary<any> = {};
  // 1 is a custom resolution. V4L2 wants both numbers in one.
  const resolution = /^(\d+)x(\d+)$/.exec(settings.resolution ?? '');
  if (settings.res_type === 1 && resolution) {
    linuxSettings.resolution = Number(resolution[1]) * 2 ** 16 + Number(resolution[2]);
  }
  return { type: 'v4l2_input', settings: linuxSettings, needsSelection: true };
}

function convertGameCapture(settings: Dictionary<any>): ILinuxSource {
  const linuxSettings = { ...settings };
  // Images of the Windows installation, the properties manager sets the ones of this one
  Object.keys(settings)
    .filter(name => /^(auto|window)_(placeholder|capture_rules)/.test(name))
    .forEach(name => delete linuxSettings[name]);
  return {
    type: 'game_capture',
    settings: linuxSettings,
    needsSelection: settings.capture_mode === 'window',
  };
}

/**
 * GDI+ stores the opacity in percent next to the color, Freetype in the highest byte of the color
 */
function convertColor(color = 0xffffff, opacity = 100) {
  return (color & 0xffffff) | (Math.round(opacity * 2.55) << 24);
}

function convertText(settings: Dictionary<any>): ILinuxSource {
  const color1 = convertColor(settings.color, settings.opacity);
  const linuxSettings: Dictionary<any> = {
    color1,
    color2: settings.gradient
      ? convertColor(settings.gradient_color, settings.gradient_opacity)
      : color1,
    font: settings.font,
    text: settings.text,
    outline: !!settings.outline,
    from_file: !!settings.read_from_file,
    text_file: settings.file,
    log_mode: !!settings.chatlog,
  };
  if (settings.chatlog_lines) linuxSettings.log_lines = settings.chatlog_lines;
  // Only the file name, it is downloaded again from the font library
  if (settings.custom_font) {
    linuxSettings.custom_font = path.win32.basename(settings.custom_font);
  }
  if (settings.extents && settings.extents_wrap !== false && settings.extents_cx) {
    linuxSettings.custom_width = settings.extents_cx;
    linuxSettings.word_wrap = true;
  }
  return { type: 'text_ft2_source', settings: linuxSettings };
}

/**
 * Returns the Linux counterpart of a Windows source, or undefined if it has none
 */
function convertSource(type: string, settings: Dictionary<any>): ILinuxSource | undefined {
  switch (type) {
    case 'game_capture':
      return convertGameCapture(settings);
    case 'monitor_capture':
      return captureDisplay(settings.monitor, settings.capture_cursor !== false);
    case 'window_capture':
      return { type: WINDOW_CAPTURE, settings: {}, needsSelection: true };
    case 'screen_capture': {
      // Captures a monitor, a window or a game, for example "monitor:0"
      const [kind, index] = String(settings.capture_source_list ?? '').split(':');
      if (kind === 'window') return { type: WINDOW_CAPTURE, settings: {}, needsSelection: true };
      if (kind === 'game') return { type: 'game_capture', settings: {} };
      return captureDisplay(kind === 'monitor' ? index : 0);
    }
    case 'dshow_input':
      return convertWebcam(settings);
    case 'wasapi_input_capture':
      return convertAudio('pulse_input_capture', settings);
    case 'wasapi_output_capture':
      return convertAudio('pulse_output_capture', settings);
    case 'text_gdiplus':
      return convertText(settings);
  }
}

/**
 * Makes the saved data of a Windows scene collection usable on Linux. Works on the plain JSON, so
 * that old collections still go through their normal migrations when they are loaded.
 * @param data Contents of the collection's file, which is not changed
 * @param supported The source and filter types that exist here
 */
export function convertCollectionToLinux(data: string, supported: ILinuxSupport) {
  const root = JSON.parse(data);
  const report: ILinuxConversionReport = { needSelection: [], removed: [] };
  const removedSources = new Set<string>();

  const convertFilters = (owner: Dictionary<any>) => {
    if (!owner.filters?.items) return;
    owner.filters.items = owner.filters.items.filter((filter: Dictionary<any>) => {
      if (!supported.filters.includes(filter.type)) {
        report.removed.push(`${owner.name}: ${filter.name}`);
        return false;
      }
      // NVIDIA's noise removal is part of its Windows SDK
      if (filter.type === 'noise_suppress_filter' && filter.settings?.method !== 'speex') {
        filter.settings = { ...filter.settings, method: 'rnnoise' };
      }
      return true;
    });
  };

  root.sources.items = root.sources.items.filter((source: Dictionary<any>) => {
    const converted = convertSource(source.type, source.settings ?? {});

    if (converted) {
      if (converted.needsSelection) report.needSelection.push(source.name);
      // Their hotkeys belong to the Windows source, except for audio: mute and push to talk
      if (!converted.type.startsWith('pulse_') && converted.type !== source.type) {
        delete source.hotkeys;
      }
      source.type = converted.type;
      source.settings = converted.settings;
    } else if (!supported.sources.includes(source.type)) {
      report.removed.push(source.name);
      removedSources.add(source.id);
      return false;
    }

    convertFilters(source);
    return true;
  });

  const removedItems = new Set<string>();
  (root.scenes?.items ?? []).forEach((scene: Dictionary<any>) => {
    convertFilters(scene);
    if (!scene.sceneItems?.items) return;
    scene.sceneItems.items = scene.sceneItems.items.filter((item: Dictionary<any>) => {
      if (!removedSources.has(item.sourceId)) return true;
      removedItems.add(item.id);
      return false;
    });
    scene.sceneItems.items.forEach((item: Dictionary<any>) => {
      if (!item.childrenIds) return;
      item.childrenIds = item.childrenIds.filter((id: string) => !removedItems.has(id));
    });
  });

  // Pairs of horizontal and vertical items
  Object.values<Dictionary<string>>(root.nodeMap?.sceneNodeMaps ?? {}).forEach(nodeMap => {
    Object.entries(nodeMap).forEach(([horizontal, vertical]) => {
      if (removedItems.has(horizontal) || removedItems.has(vertical)) delete nodeMap[horizontal];
    });
  });

  // Version 1 files have a single transition under another name
  const transitions = root.transitions?.transitions ?? [root.transitions ?? root.transition];
  transitions.forEach((transition?: Dictionary<any>) => {
    if (!['motion_transition', 'shuffle_transition'].includes(transition?.type)) return;
    transition.type = 'fade_transition';
    transition.settings = {};
  });

  // Collab Cam does not exist here
  delete root.guestCam;

  root.operatingSystem = OS.Linux;
  return { report, data: JSON.stringify(root, null, 2) };
}
