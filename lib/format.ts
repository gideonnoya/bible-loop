const TIME_ZONE = "Europe/Amsterdam";

export function formatListeningTime(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remain = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${remain}s`;
  return `${remain}s`;
}

export function formatWhen(iso: string | null) {
  if (!iso) return "Not heard yet";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Not heard yet";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatSpeed(speed: number) {
  return speed === 1 ? "1×" : `${speed}×`;
}
