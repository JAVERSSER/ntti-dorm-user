/**
 * Runs right after Tailwind on every .css file (see turbopack.rules in next.config.ts).
 *
 * Tailwind v4 wraps its styles in cascade layers (@layer theme / base / utilities).
 * Browsers before iOS 15.4 and Chrome 99 do not know @layer and skip everything inside it,
 * so old phones got a page with no styling at all. This unwraps the layers (same rules,
 * same order) so every browser reads them. Colour fallbacks for old browsers are added
 * later by Next.js from the "browserslist" in package.json.
 *
 *   @layer x { ...rules }  ->  ...rules
 *   @layer a, b;           ->  (removed: it only sets the layer order)
 *
 * Tailwind also gives its --tw-* variables (shadows, rings, translate, scale…) their
 * starting values only on Safari / Firefox, behind an @supports test. Old Chrome and
 * Android WebView (before 85) pass neither test, so we make that block apply everywhere.
 * None of these variables inherit, so modern browsers see no difference.
 */
function unwrapLayers(css) {
  let out = "";
  const drop = []; // one entry per open "{": true when its "}" belongs to an unwrapped @layer
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end === -1 ? css.length : end + 2;
      out += css.slice(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === "\\" ? 2 : 1;
      out += css.slice(i, j + 1);
      i = j + 1;
    } else if (c === "@" && /^@layer[\s{;]/i.test(css.slice(i, i + 7))) {
      let j = i + 6;
      while (j < css.length && css[j] !== "{" && css[j] !== ";") j++;
      if (css[j] === "{") drop.push(true);
      i = j + 1; // skip "@layer name {" or "@layer a, b;"
    } else if (c === "{") {
      drop.push(false);
      out += c;
      i++;
    } else if (c === "}") {
      if (!drop.pop()) out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const TW_PROPERTY_FALLBACK = /@supports\s*\(\s*\(\s*\(?\s*-webkit-hyphens:\s*none\s*\)?\s*\)\s*and\s*\(\s*not\s*\(\s*margin-trim:\s*inline\s*\)\s*\)\s*\)\s*or\s*\([^{]*\{/g;

module.exports = function cssLegacyLoader(source) {
  return unwrapLayers(String(source)).replace(TW_PROPERTY_FALLBACK, "@supports (display: block) {");
};
module.exports.unwrapLayers = unwrapLayers;
