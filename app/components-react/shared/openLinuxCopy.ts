import { confirmAsync } from 'components-react/modals';
import { Services } from 'components-react/service-provider';
import { $t } from 'services/i18n';
import type { ISceneCollectionsManifestEntry } from 'services/scene-collections';
import { getOS, OS } from 'util/operating-systems';

/**
 * Whether a collection can't be loaded here, but a converted copy of it can
 */
export function canOpenAsLinuxCopy(collection: ISceneCollectionsManifestEntry) {
  return getOS() === OS.Linux && collection.operatingSystem === OS.Windows;
}

/**
 * Offers to open a Windows scene collection as a converted copy
 */
export async function openLinuxCopy(collection: ISceneCollectionsManifestEntry) {
  const confirmed = await confirmAsync({
    title: $t('Open "%{name}" as a Linux copy?', { name: collection.name }),
    content: $t(
      'This scene collection was made on Windows. The copy uses the Linux version of its sources. The original is not changed.',
    ),
    okText: $t('Open Copy'),
  });
  if (confirmed) Services.SceneCollectionsService.actions.openAsLinuxCopy(collection.id);
}
