// v5.2.0 — server-side theme preset resolution for the root layout.
// Separate from lib/theme.ts because it touches cookies + Prisma.
import { cookies } from "next/headers";
import { getSession } from "./auth";
import { prisma } from "./prisma";
import { ZOOM_COOKIE, isScreenZoom } from "./screen-zoom";
import {
  DEFAULT_THEME_PRESET,
  THEME_COOKIE,
  isThemePreset,
  type ThemePreset,
} from "./theme";

export async function resolveThemePreset(): Promise<{
  preset: ThemePreset;
  familyDefault: ThemePreset;
  // v5.2.1 — whole-app zoom setting ("auto" or a factor string).
  screenZoom: string;
}> {
  let familyDefault: ThemePreset = DEFAULT_THEME_PRESET;
  const cookieZoom = cookies().get(ZOOM_COOKIE)?.value;
  let screenZoom = isScreenZoom(cookieZoom) ? cookieZoom : "auto";
  try {
    const s = await prisma.appSettings.findUnique({
      where: { id: "singleton" },
      select: { themePreset: true },
    });
    if (isThemePreset(s?.themePreset)) familyDefault = s.themePreset;

    const session = await getSession();
    if (session?.did) {
      const d = await prisma.localDevice.findUnique({
        where: { id: session.did },
        select: { themePreset: true, screenZoom: true },
      });
      // Kiosks keep their zoom on the device row, not a cookie.
      screenZoom = isScreenZoom(d?.screenZoom) ? d.screenZoom : "auto";
      if (isThemePreset(d?.themePreset)) {
        return { preset: d.themePreset, familyDefault, screenZoom };
      }
      return { preset: familyDefault, familyDefault, screenZoom };
    }
  } catch {
    // DB unavailable (first boot, migrations running) — fall through to the
    // cookie / built-in default rather than failing the whole page.
  }
  const fromCookie = cookies().get(THEME_COOKIE)?.value;
  if (isThemePreset(fromCookie)) return { preset: fromCookie, familyDefault, screenZoom };
  return { preset: familyDefault, familyDefault, screenZoom };
}
