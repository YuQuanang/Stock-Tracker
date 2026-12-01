import type { CapacitorConfig } from "@capacitor/cli";

const rawServerUrl = process.env.CAPACITOR_SERVER_URL?.trim();
const serverUrl =
  rawServerUrl && rawServerUrl.length > 0
    ? rawServerUrl.replace(/\/+$/, "")
    : "http://10.0.2.2:3000";

const isHttpCleartext = /^http:\/\//i.test(serverUrl);

const config: CapacitorConfig = {
  appId: "app.kestrel.folio",
  appName: "Kestrel",
  webDir: "mobile-shell",
  backgroundColor: "#0E1117",
  server: {
    url: serverUrl,
    cleartext: isHttpCleartext,
    errorPath: "index.html",
    androidScheme: isHttpCleartext ? "http" : "https",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 500,
      launchAutoHide: true,
      backgroundColor: "#0E1117",
      showSpinner: false,
    },
    SystemBars: {
      insetsHandling: "disable",
      style: "DARK",
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0E1117",
      overlaysWebView: true,
    },
  },
};

export default config;
