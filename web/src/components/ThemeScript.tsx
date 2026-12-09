import { AUTO_ZOOM_BASE_WIDTH, AUTO_ZOOM_MAX } from "@/lib/screen-zoom";

// Inline theme bootstrap — runs before React mounts so we never flash the wrong theme.
//
// v5.2.1 — also applies the per-device screen size (whole-app CSS zoom).
// The server stamps <html data-screen-zoom="auto|1.5|…"> (kiosk row or the
// fh_zoom cookie); "auto" needs the window width, so it's resolved here and
// re-resolved on resize. Keep the formula in sync with lib/screen-zoom.ts.
export function ThemeScript() {
  const code = `
    (function(){
      try {
        var stored = localStorage.getItem('familyhub-theme');
        var sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        var useDark = stored ? stored === 'dark' : sysDark;
        document.documentElement.classList.toggle('dark', useDark);
      } catch (e) {}
      try {
        var el = document.documentElement;
        var apply = function(){
          var s = el.getAttribute('data-screen-zoom') || 'auto';
          var z = s === 'auto'
            ? Math.min(${AUTO_ZOOM_MAX}, Math.max(1, Math.round(window.innerWidth / ${AUTO_ZOOM_BASE_WIDTH} * 20) / 20))
            : parseFloat(s);
          if (!(z > 0)) z = 1;
          el.style.setProperty('zoom', String(z));
          el.style.setProperty('--app-zoom', String(z));
          window.dispatchEvent(new Event('familyhub:zoom'));
        };
        apply();
        var t;
        window.addEventListener('resize', function(){
          clearTimeout(t);
          t = setTimeout(function(){
            if ((el.getAttribute('data-screen-zoom') || 'auto') === 'auto') apply();
          }, 150);
        });
      } catch (e) {}
    })();
  `;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}
