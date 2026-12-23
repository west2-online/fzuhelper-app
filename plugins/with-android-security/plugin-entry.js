const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod, withMainApplication } = require('@expo/config-plugins');

module.exports = function withAndroidSecurity(config) {
  config = withAppBuildGradle(config, mod => {
    const statement = 'apply from: "./security/security.gradle"';
    if (!mod.modResults.contents.includes(statement)) {
      mod.modResults.contents += `\n${statement}\n`;
    }
    return mod;
  });

  config = withMainApplication(config, mod => {
    if (mod.modResults.language !== 'kt') {
      throw new Error('Android security requires a Kotlin MainApplication.');
    }

    const statement = 'System.loadLibrary("fzuhelper_security")';
    if (!mod.modResults.contents.includes(statement)) {
      const anchor = /override fun onCreate\(\)\s*\{\s*super\.onCreate\(\)/;
      if (!anchor.test(mod.modResults.contents)) {
        throw new Error('Cannot find MainApplication.onCreate for Android security.');
      }
      mod.modResults.contents = mod.modResults.contents.replace(anchor, `$&\n    ${statement}`);
    }
    return mod;
  });

  return withDangerousMod(config, [
    'android',
    async mod => {
      const app = path.join(mod.modRequest.platformProjectRoot, 'app');
      const source = __dirname;

      fs.cpSync(path.join(source, 'security.gradle'), path.join(app, 'security/security.gradle'), { recursive: true });
      fs.cpSync(path.join(source, 'jni'), path.join(app, 'src/main/jni'), { recursive: true });

      return mod;
    },
  ]);
};
