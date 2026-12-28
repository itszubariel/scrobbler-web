export interface TabDef {
  id: string;
  label: string;
}

export interface SectionDef {
  id: string;
  label: string;
  key: string;
  tabs: TabDef[];
}

export const SECTIONS: SectionDef[] = [
  {
    id: "overview",
    label: "home",
    key: "1",
    tabs: [
      { id: "overview", label: "overview" },
      { id: "recent", label: "recent" },
      { id: "loved", label: "loved" },
      { id: "onthisday", label: "on this day" },
      { id: "obsession", label: "obsession" },
    ],
  },
  {
    id: "charts",
    label: "charts",
    key: "2",
    tabs: [
      { id: "grid", label: "top charts" },
      { id: "timeline", label: "timeline" },
      { id: "taste", label: "taste" },
      { id: "clock", label: "clock" },
    ],
  },
  {
    id: "insights",
    label: "insights",
    key: "3",
    tabs: [
      { id: "personality", label: "personality" },
      { id: "era", label: "era" },
      { id: "milestones", label: "milestones" },
      { id: "streaks", label: "streaks" },
      { id: "bingo", label: "bingo" },
      { id: "roast", label: "roast" },
    ],
  },
  {
    id: "discover",
    label: "discover",
    key: "4",
    tabs: [
      { id: "foryou", label: "for you" },
      { id: "guess", label: "guess" },
    ],
  },
  { id: "wrapped", label: "wrapped", key: "5", tabs: [] },
];

export const LEGACY_PATHS: Record<string, string> = {
  recent: "overview/recent",
  taste: "charts/taste",
  streaks: "insights/streaks",
};

export type SectionId = string;

export function sectionPath(username: string, id: string): string {
  const [section, tab] = id.split("/");
  const def = SECTIONS.find((s) => s.id === section);
  const base = section === "overview" ? `/user/${username}` : `/user/${username}/${section}`;
  if (!tab || !def || tab === def.tabs[0]?.id) return base;
  return section === "overview" ? `/user/${username}/overview/${tab}` : `${base}/${tab}`;
}
