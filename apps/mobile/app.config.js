import { config as loadDotEnv } from 'dotenv';

// Expo's CI flag must also apply to this explicit configuration loader.
if (process.env.EXPO_NO_DOTENV !== '1') loadDotEnv({ quiet: true });

const releaseChannel=process.env.BEVANS_RELEASE_CHANNEL;
const releaseName=process.env.BEVANS_RELEASE_VERSION_NAME;
const releaseCode=Number(process.env.BEVANS_RELEASE_VERSION_CODE);
if(releaseChannel&&(!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(releaseName||'')||!Number.isSafeInteger(releaseCode)||releaseCode<1||releaseCode>2147483647))throw Error('Versionamento de release inválido.');

export default {
  expo: {
    name: "BeVans",
    slug: "bevans-app",
    version: releaseChannel ? releaseName : "1.0.0",
    orientation: "default",
    icon: "./assets/images/logo-app.png",
    scheme: "bevans",
    userInterfaceStyle: "automatic",
    splash: {
      image: "./assets/images/splash-icon.png",
      resizeMode: "contain",
      backgroundColor: "#ffffff"
    },
    ios: {
      supportsTablet: true
    },
    android: {
      package: "com.bevans.app",
      ...(releaseChannel?{versionCode:releaseCode}:{}),
      adaptiveIcon: {
        backgroundColor: "#E6F4FE",
        foregroundImage: "./assets/images/logo-app.png",
        backgroundImage: "./assets/images/android-icon-background.png",
        monochromeImage: "./assets/images/android-icon-monochrome.png"
      },
      predictiveBackGestureEnabled: false,
      usesCleartextTraffic: !process.env.EXPO_PUBLIC_APP_ENV || process.env.EXPO_PUBLIC_APP_ENV === 'development',
      ...(process.env.GOOGLE_SERVICES_JSON ? {googleServicesFile:process.env.GOOGLE_SERVICES_JSON} : {})
    },
    web: {
      bundler: "metro",
      output: "static",
      favicon: "./assets/images/logo-app.png"
    },
    plugins: [
      "expo-router",
      "./plugins/withNavigationPip.cjs",
      "./plugins/withReleaseIdentity.cjs",
      "./plugins/withMinimumAndroidSdk.cjs",
      ["expo-location", { isAndroidBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true }],
      ["expo-notifications", { defaultChannel: "operacional" }],
      "expo-font",
      "@react-native-community/datetimepicker",
      "expo-secure-store",
      "expo-splash-screen",
      "expo-status-bar",
      "expo-web-browser",
      "@react-native-google-signin/google-signin",
      [
        "@rnmapbox/maps",
        {
          RNMapboxMapsImpl: "mapbox"
        }
      ]
    ],
    experiments: {
      typedRoutes: true
    },
    extra: {
      eas: {
        projectId: "11c8b986-a17f-4f77-880f-b8770bd55722"
      }
    }
  }
};
