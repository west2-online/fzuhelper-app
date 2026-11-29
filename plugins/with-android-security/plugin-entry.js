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
    const statement = 'if (!BuildConfig.DEBUG) com.west2online.security.AndroidSecurity.install(this)';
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
      const javaDir = path.join(app, 'src/main/java/com/west2online/security');
      fs.mkdirSync(javaDir, { recursive: true });
      fs.copyFileSync(path.join(source, 'AndroidSecurity.kt'), path.join(javaDir, 'AndroidSecurity.kt'));
      const rules = path.join(app, 'proguard-rules.pro');
      const keep = '-keep class com.west2online.security.AndroidSecurity { *; }';
      const contents = fs.readFileSync(rules, 'utf8');
      if (!contents.includes(keep)) fs.appendFileSync(rules, `\n# JNI entry points\n${keep}\n`);
      return mod;
    },
  ]);
};
