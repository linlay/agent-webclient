import { createContext } from "react";

/** In mobile sort mode a touch grip uses the same order mutation as desktop drag. */
export const SidebarTouchContext = createContext(false);
