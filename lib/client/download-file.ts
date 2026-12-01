"use client";

import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export function isNativeMobileApp(): boolean {
  return typeof window !== "undefined" && Capacitor.isNativePlatform();
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, "-").trim();
  return cleaned.length > 0 ? cleaned : "kestrel-export.txt";
}

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) {
    return null;
  }
  const utf8Match = /filename\*=UTF-8''([^;\n]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename="?([^";\n]+)"?/i.exec(header);
  return plainMatch?.[1]?.trim() ?? null;
}

/**
 * Saves or shares UTF-8 text content (`CSV` or `JSON`).
 * - Web browsers: triggers a standard `<a download>` Blob download.
 * - Capacitor Android APK: writes to cache directory and opens the native
 *   Android Save / Share sheet so files save cleanly to Downloads or Drive.
 */
export async function downloadTextContent(options: {
  content: string;
  filename: string;
  mimeType: string;
}): Promise<void> {
  const safeName = sanitizeFilename(options.filename);

  if (isNativeMobileApp()) {
    const written = await Filesystem.writeFile({
      path: safeName,
      data: options.content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: safeName,
      url: written.uri,
      dialogTitle: `Save or share ${safeName}`,
    });
    return;
  }

  const blob = new Blob([options.content], { type: options.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * Downloads a file from an authenticated Kestrel API endpoint on native Android
 * (`@capacitor/filesystem` + `@capacitor/share`), or navigates directly on web.
 */
export async function downloadFromApiUrl(
  url: string,
  fallbackFilename: string,
): Promise<void> {
  if (!isNativeMobileApp()) {
    window.location.assign(url);
    return;
  }

  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) {
    throw new Error(`Export failed (${response.status}).`);
  }

  const headerFilename = parseContentDispositionFilename(
    response.headers.get("content-disposition"),
  );
  const filename = sanitizeFilename(headerFilename ?? fallbackFilename);
  const content = await response.text();
  const mimeType =
    response.headers.get("content-type") ?? "text/plain;charset=utf-8";

  await downloadTextContent({ content, filename, mimeType });
}
