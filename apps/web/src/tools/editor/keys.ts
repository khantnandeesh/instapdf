/** A shortcut as its keys read on this device, for a tooltip: "Mod+Z" is "Ctrl+Z", and "⌘Z" on a Mac. */
export const onMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const keysLabel = (keys: string) => (onMac() ? keys.replace("Shift+", "⇧").replace("Mod+", "⌘") : keys.replace("Mod+", "Ctrl+"));
