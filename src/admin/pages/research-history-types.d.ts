import type { ReactNode } from "react";
import type { SavedResearch } from "../../research-history-types";

export type RenderResearch = (saved: SavedResearch) => ReactNode;
