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
      const jniDir = path.join(app, 'src/main/jni');

      fs.cpSync(path.join(source, 'security.gradle'), path.join(app, 'security/security.gradle'), { recursive: true });
      fs.cpSync(path.join(source, 'jni/security'), path.join(jniDir, 'security'), { recursive: true });

      const cmakePath = path.join(jniDir, 'CMakeLists.txt');
      if (fs.existsSync(cmakePath)) {
        let contents = fs.readFileSync(cmakePath, 'utf8');
        const additions = [];
        if (!contents.includes('CMAKE_EXPORT_COMPILE_COMMANDS')) {
          additions.push('set(CMAKE_EXPORT_COMPILE_COMMANDS ON)');
        }
        if (!contents.includes('add_subdirectory(security)')) {
          additions.push('add_subdirectory(security)');
        }
        if (!contents.includes('add_dependencies(appmodules fzuhelper_security)')) {
          additions.push('add_dependencies(appmodules fzuhelper_security)');
        }
        if (additions.length > 0) {
          if (!contents.endsWith('\n')) {
            contents += '\n';
          }
          contents += `\n${additions.join('\n')}\n`;
          fs.writeFileSync(cmakePath, contents, 'utf8');
        }
      } else {
        fs.cpSync(path.join(source, 'jni/CMakeLists.txt'), cmakePath);
      }

      return mod;
    },
  ]);
};
