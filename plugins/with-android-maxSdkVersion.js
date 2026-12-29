const { withAndroidManifest, withAppBuildGradle } = require('@expo/config-plugins');

const targetPermissions = [
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
];
const maxSdkVersion = '29';

module.exports = function withPermissionMaxSdkVersion(config) {
  config = withAndroidManifest(config, (config) => {
    const androidManifest = config.modResults.manifest;

    if (!androidManifest['uses-permission']) {
      androidManifest['uses-permission'] = [];
    }

    androidManifest['uses-permission'].forEach((perm) => {
      const attrs = perm.$ || {};
      const name = attrs['android:name'];
      if (targetPermissions.includes(name)) {
        attrs['android:maxSdkVersion'] = maxSdkVersion;
        attrs['tools:replace'] = 'android:maxSdkVersion';
      }
    });

    return config;
  });

  // Expo 会移除依赖中未限制 SDK 的同名权限上限，在其合并任务结束后仅恢复存储权限。
  return withAppBuildGradle(config, (config) => {
    const patch = `
tasks.matching { it.name.startsWith("expo") && it.name.endsWith("OverrideMaxSdkConflicts") }.configureEach {
    doLast { task ->
        def manifest = task.modifiedManifestOut.get().asFile
        def xml = new groovy.xml.XmlParser(false, false).parse(manifest)
        def permissions = ${JSON.stringify(targetPermissions)}
        def changed = xml.'uses-permission'.findAll {
            it.'@android:name' in permissions && it.'@android:maxSdkVersion' != '${maxSdkVersion}'
        }
        if (changed) {
            changed.each { it.'@android:maxSdkVersion' = '${maxSdkVersion}' }
            manifest.setText(groovy.xml.XmlUtil.serialize(xml), 'UTF-8')
        }
    }
}
`;
    if (!config.modResults.contents.includes(patch)) {
      config.modResults.contents += patch;
    }
    return config;
  });
};
