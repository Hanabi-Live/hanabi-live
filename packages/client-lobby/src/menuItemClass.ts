/**
 * The classes of a button or link that fills a row of a menu, such as the menu of a user or the
 * list of curated variants. Each menu adds its own spacing and background.
 */
export const MENU_ITEM_CLASS = [
  "tw:flex tw:w-full tw:cursor-pointer tw:items-center tw:rounded-[3px] tw:border-none tw:text-left",
  "tw:[font-family:inherit] tw:[font-size:inherit] tw:[font-weight:inherit] tw:text-(--text)",
  "tw:hover:bg-(--row-hover-bg) tw:hover:text-(--menu-hover-text)",
].join(" ");
