/**
 * Footer — the one footer every page renders, so the copyright line,
 * spacing and colors stay identical everywhere. `mt-auto` pins it to the
 * bottom of the page's `min-h-screen flex flex-col` root even when the
 * page content is short.
 */
export default function Footer() {
  return (
    <footer
      className="relative z-10 mt-auto text-center py-5 border-t text-xs font-mono text-gray-500"
      style={{ borderColor: 'var(--line, rgba(255,255,255,0.07))' }}
    >
      © {new Date().getFullYear()} URBAN EYE INC. — AI Traffic Intelligence Platform
    </footer>
  );
}
