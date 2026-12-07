/**
 * What a tool shows behind Options while the part that holds its options is still on its way (a tool
 * whose panel is a lazy part: HTML to PDF). The dock sees it and holds the sheet back, with the shared
 * busy look on the Options button if it is pressed, until the options themselves are there. A module of
 * its own: the dock's lazy part and a tool's first load both name it, and nothing else comes with it.
 */
export const OptionsPending = () => null;
