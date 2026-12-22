import { IconButton } from "../ui/IconButton";
import { siteCopy } from "./copy";
import { SunIcon } from "./site-icons";

/**
 * The theme switch at the right end of the site header (spec U8): the kit's quiet icon button, a
 * toggle named "Light theme". Off is the default (dark). It is server HTML only: ThemeScript's one
 * listener flips the theme and sets `aria-pressed`, which the kit draws as switched on. Hidden
 * without scripts, where it could do nothing. Its name is also its `title`: the kit's tooltip opens
 * upwards, off the top of the screen here.
 */
export function ThemeSwitch() {
  return (
    <IconButton
      label={siteCopy.themeLight}
      title={siteCopy.themeLight}
      icon={<SunIcon size={22} />}
      pressed={false}
      tooltip={false}
      data-theme-switch=""
      suppressHydrationWarning
      className="ip-js-only ms-auto"
    />
  );
}
