import { lazy } from "react";
import type { ComponentType } from "react";

type Loader = () => Promise<{ default: ComponentType<{ username: string }> }>;

export const tabLoaders: Record<string, Loader> = {
  "overview/recent": () => import("./RecentTracks"),
  "overview/loved": () => import("./Loved"),
  "overview/onthisday": () => import("./OnThisDay"),
  "overview/obsession": () => import("./Obsession"),
  "charts/grid": () => import("./Charts"),
  "charts/timeline": () => import("./Timeline"),
  "charts/taste": () => import("./Taste"),
  "charts/clock": () => import("./Clock"),
  "insights/personality": () => import("./Insights"),
  "insights/era": () => import("./Era"),
  "insights/milestones": () => import("./Milestones"),
  "insights/streaks": () => import("./Streaks"),
  "insights/bingo": () => import("./Bingo"),
  "insights/roast": () => import("./Roast"),
  "discover/foryou": () => import("./Discover"),
  "discover/guess": () => import("./Guess"),
  "wrapped/wrapped": () => import("./Wrapped"),
};

export const tabComponents: Record<string, ComponentType<{ username: string }>> =
  Object.fromEntries(
    Object.entries(tabLoaders).map(([k, load]) => [k, lazy(load)]),
  );
