import { useState } from "react";

// The browser's own timezone is never used. Display an existing instant in
// the season zone where available; the offset remains an explicit input.
// The server remains the authority for calendar ordering and validity.
// Offset the zone has right now, used to prefill an empty date.
function currentOffset(zone: string): string {
  try {
    const name = new Intl.DateTimeFormat("en-CA", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value ?? "";
    const offset = name === "GMT" ? "+00:00" : name.replace(/^GMT/, "");
    return /^[+-][0-9]{2}:[0-9]{2}$/.test(offset) ? offset : "+00:00";
  } catch {
    return "+00:00";
  }
}

function initialParts(value: string, zone: string): { local: string; offset: string } {
  const fallback = currentOffset(zone);
  if (!value) return { local: "", offset: fallback };
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return { local: "", offset: fallback };
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
      timeZoneName: "longOffset",
    }).formatToParts(date);
    const get = (name: string) => parts.find(p => p.type === name)?.value ?? "";
    const zoneName = get("timeZoneName");
    const offset = zoneName === "GMT" ? "+00:00" : zoneName.replace(/^GMT/, "");
    if (!/^[+-][0-9]{2}:[0-9]{2}$/.test(offset)) throw new Error("Unsupported offset");
    return { local: get("year") + "-" + get("month") + "-" + get("day") + "T" + get("hour") + ":" + get("minute") + ":" + get("second"), offset };
  } catch {
    return { local: date.toISOString().slice(0, 19), offset: "+00:00" };
  }
}

function compose(local: string, offset: string): string {
  if (!local || !/^[+-](?:0[0-9]|1[0-4]):[0-5][0-9]$/.test(offset)) return "";
  if (offset.slice(1, 3) === "14" && offset.slice(4) !== "00") return "";
  const full = local.length === 16 ? local + ":00" : local;
  const value = full + offset;
  return Number.isFinite(Date.parse(value)) ? value : "";
}

export function EditorialDateInput({ id, label, initial = "", zone, onChange }: {
  id: string; label: string; initial?: string; zone: string; onChange: (value: string) => void;
}) {
  const [parts, setParts] = useState(() => initialParts(initial, zone));
  const value = compose(parts.local, parts.offset);
  const update = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch };
    setParts(next);
    onChange(compose(next.local, next.offset));
  };
  return <div className="stack">
    <label htmlFor={id}>{label}</label>
    <div className="editorial-date-fields">
      <input id={id} type="datetime-local" step="1" value={parts.local} onChange={e => update({ local: e.target.value })} required />
      <div className="stack">
        <label htmlFor={id + "-offset"}>Décalage UTC — {label}</label>
        <input id={id + "-offset"} value={parts.offset} onChange={e => update({ offset: e.target.value })}
          required pattern="[+-][0-9]{2}:[0-9]{2}" maxLength={6} placeholder="+01:00" />
      </div>
    </div>
    {parts.local && !value ? <p className="muted" role="status">Décalage invalide. Vérifiez le format UTC.</p> : null}
  </div>;
}
