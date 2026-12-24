/** Countries a form can offer time zones for. Add one here, then list it in the form's question. */
export const TIME_ZONES = {
  CA: {
    name: "Canada",
    zones: {
      "America/St_Johns": "Newfoundland (St. John's)",
      "America/Halifax": "Atlantic (Halifax)",
      "America/Toronto": "Eastern (Toronto, Montreal)",
      "America/Winnipeg": "Central (Winnipeg)",
      "America/Regina": "Saskatchewan (Regina)",
      "America/Edmonton": "Mountain (Calgary, Edmonton)",
      "America/Vancouver": "Pacific (Vancouver)",
      "America/Whitehorse": "Yukon (Whitehorse)",
    },
  },
  US: {
    name: "United States",
    zones: {
      "America/New_York": "Eastern (New York)",
      "America/Chicago": "Central (Chicago)",
      "America/Denver": "Mountain (Denver)",
      "America/Phoenix": "Arizona (Phoenix)",
      "America/Los_Angeles": "Pacific (Los Angeles)",
      "America/Anchorage": "Alaska (Anchorage)",
      "Pacific/Honolulu": "Hawaii (Honolulu)",
    },
  },
} as const satisfies Record<string, { name: string; zones: Record<string, string> }>;
export type TimeZoneCountry = keyof typeof TIME_ZONES;
export const TIME_ZONE_COUNTRIES = Object.keys(TIME_ZONES) as TimeZoneCountry[];

export function timeZoneGroups(countries: readonly TimeZoneCountry[]) {
  return countries.map((c) => ({
    name: TIME_ZONES[c].name,
    zones: Object.entries(TIME_ZONES[c].zones).map(([value, label]) => ({ value, label })),
  }));
}

export const isOfferedTimeZone = (zone: string) =>
  timeZoneGroups(TIME_ZONE_COUNTRIES).some((g) => g.zones.some((z) => z.value === zone));

/** "Eastern (Toronto, Montreal)", or the plain zone name for one that is not offered. */
export function timeZoneLabel(zone: string): string {
  for (const group of timeZoneGroups(TIME_ZONE_COUNTRIES)) {
    const match = group.zones.find((z) => z.value === zone);
    if (match) return match.label;
  }
  return zone.replaceAll("_", " ");
}
