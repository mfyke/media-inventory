import { useEffect, useState } from "react";

export function useLocalState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...initial, ...JSON.parse(raw) } : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue];
}

export const MEDIA_TYPES = ["book", "dvd", "music", "game", "other"];
export const CONDITIONS = ["new", "like_new", "very_good", "good", "acceptable"];
export const CHANNELS = ["amazon", "ebay", "other"];
export const STATUSES = ["sourced", "listed", "shipped", "sold"];

export const CONDITION_LABEL = {
  new: "New", like_new: "Like New", very_good: "Very Good", good: "Good", acceptable: "Acceptable",
};

export const MEDIA_ICON = {
  book: "📖", dvd: "📀", music: "🎵", game: "🎮", other: "📦",
};
