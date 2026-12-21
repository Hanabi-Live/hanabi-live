// The site's own stylesheets, and the code that names their classes and their icons.

/**
 * The site's own stylesheets, as globs in "public/css". The Font Awesome stylesheets in "lib" are
 * not the site's own.
 */
export const STYLESHEETS = [
  "defaults.css",
  "app/*.css",
  "overrides.css",
] as const;

/** The directories of the code that names the classes of the stylesheets. */
export const CODE_DIRECTORIES = [
  "packages/client/src",
  "packages/client-core/src",
  "packages/client-game/src",
  "packages/client-lobby/src",
  "server/src",
  "server/templates",
] as const;

/**
 * The directories of the code that names Font Awesome icons. The standalone pages use icons, but
 * not the classes of the site's stylesheets.
 */
export const ICON_DIRECTORIES = [
  ...CODE_DIRECTORIES,
  "public/standalone",
] as const;

/** The files in these directories that can name a class or an icon. */
export const CODE_FILES = "**/*.{html,rs,ts,tsx}";
