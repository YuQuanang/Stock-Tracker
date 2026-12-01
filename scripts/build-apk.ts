/**
 * Builds an installable Android APK (`dist/kestrel-debug.apk` or
 * `dist/kestrel-release.apk`) using Capacitor + Gradle.
 *
 * Automatically locates Android Studio's bundled JDK (`jbr`) and the macOS
 * Android SDK (`~/Library/Android/sdk`) when `JAVA_HOME` / `ANDROID_HOME` are
 * not already exported in the shell.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const mode = process.argv[2] === "release" ? "release" : "debug";

function resolveJavaHome(): string | undefined {
  if (process.env.JAVA_HOME && existsSync(process.env.JAVA_HOME)) {
    return process.env.JAVA_HOME;
  }
  const candidates = [
    "/Applications/Android Studio.app/Contents/jbr/Contents/Home",
    path.join(
      os.homedir(),
      "Applications/Android Studio.app/Contents/jbr/Contents/Home",
    ),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

function resolveAndroidSdk(): string | undefined {
  const fromEnv =
    process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || "";
  if (fromEnv && existsSync(fromEnv)) {
    return fromEnv;
  }
  const macDefault = path.join(os.homedir(), "Library", "Android", "sdk");
  return existsSync(macDefault) ? macDefault : undefined;
}

function main(): void {
  const rootDir = process.cwd();
  const androidDir = path.join(rootDir, "android");
  if (!existsSync(androidDir)) {
    throw new Error(
      "Missing android/ directory. Run `npx cap add android` first.",
    );
  }

  const javaHome = resolveJavaHome();
  const androidSdk = resolveAndroidSdk();

  if (!androidSdk) {
    throw new Error(
      "Android SDK not found. Set ANDROID_HOME or install Android Studio SDK at ~/Library/Android/sdk.",
    );
  }

  // Ensure local.properties points Gradle to the local Android SDK.
  const localPropsPath = path.join(androidDir, "local.properties");
  const escapedSdk = androidSdk.replace(/\\/g, "\\\\").replace(/:/g, "\\:");
  writeFileSync(localPropsPath, `sdk.dir=${escapedSdk}\n`, "utf8");

  const buildEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ANDROID_HOME: androidSdk,
    ANDROID_SDK_ROOT: androidSdk,
  };
  if (javaHome) {
    buildEnv.JAVA_HOME = javaHome;
    buildEnv.PATH = `${path.join(javaHome, "bin")}:${path.join(androidSdk, "platform-tools")}:${process.env.PATH ?? ""}`;
  }

  // 1. Sync Capacitor config & offline assets
  execFileSync("npx", ["tsx", "scripts/sync-android.ts"], {
    cwd: rootDir,
    stdio: "inherit",
    env: buildEnv,
  });

  // 2. If building a signed release APK, ensure a local signing keystore exists.
  const keystorePath = path.join(androidDir, "kestrel-release-key.jks");
  if (mode === "release" && !existsSync(keystorePath)) {
    const keytoolBin = javaHome
      ? path.join(javaHome, "bin", "keytool")
      : "keytool";
    console.log("Generating local release keystore (android/kestrel-release-key.jks)...");
    execFileSync(
      keytoolBin,
      [
        "-genkeypair",
        "-v",
        "-keystore",
        keystorePath,
        "-alias",
        "kestrel",
        "-keyalg",
        "RSA",
        "-keysize",
        "2048",
        "-validity",
        "10000",
        "-storepass",
        "kestrel-local-release",
        "-keypass",
        "kestrel-local-release",
        "-dname",
        "CN=Kestrel Portfolio, OU=Personal, O=Kestrel, L=Singapore, S=SG, C=SG",
      ],
      { stdio: "inherit", env: buildEnv },
    );
  }

  // 3. Run Gradle assemble task
  const gradleTask = mode === "release" ? "assembleRelease" : "assembleDebug";
  console.log(`\nBuilding Android APK (:app:${gradleTask})...`);
  execFileSync("./gradlew", [gradleTask, "--no-daemon"], {
    cwd: androidDir,
    stdio: "inherit",
    env: buildEnv,
  });

  // 4. Copy output APK to dist/
  const sourceApk =
    mode === "release"
      ? path.join(
          androidDir,
          "app",
          "build",
          "outputs",
          "apk",
          "release",
          "app-release.apk",
        )
      : path.join(
          androidDir,
          "app",
          "build",
          "outputs",
          "apk",
          "debug",
          "app-debug.apk",
        );

  if (!existsSync(sourceApk)) {
    throw new Error(`Expected APK output not found at ${sourceApk}`);
  }

  const distDir = path.join(rootDir, "dist");
  mkdirSync(distDir, { recursive: true });
  const targetApk = path.join(distDir, `kestrel-${mode}.apk`);
  copyFileSync(sourceApk, targetApk);

  console.log(`\nAPK ready: ${targetApk}`);
}

main();
