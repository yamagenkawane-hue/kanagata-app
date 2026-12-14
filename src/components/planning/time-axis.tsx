import { useEffect, useState, type ReactNode } from "react";
import { chartMinute } from "@/domain/chart-time";
import { dateTimeLabel, localInput, timeLabel } from "@/domain/planning";

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

export function rangeLabel(start: string, end: string) {
  const sameDay = localInput(start).slice(0, 10) === localInput(end).slice(0, 10);
  return dateTimeLabel(start) + " ～ " + (sameDay ? timeLabel(end) : dateTimeLabel(end));
}

export function shortDate(day: string) {
  const date = new Date(day + "T00:00:00Z");
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${weekdays[date.getUTCDay()]}）`;
}

export function DayHeading({ day, width, working, singleDay }: {
  day: string; width: number; working: boolean | undefined; singleDay: boolean;
}) {
  const step = singleDay ? 0.5 : 3;
  return <div className={working ? "day-heading" : "day-heading off-day"} style={{ width }}>
    <div>
      <strong>{shortDate(day)}</strong>
      {!working && <em>{working === undefined ? "未設定" : "休日"}</em>}
    </div>
    <div className={singleDay ? "hour-heading half-hours" : "hour-heading"}>
      {Array.from({ length: singleDay ? 30 : 6 }, (_, index) => {
        const hour = 7 + index * step;
        return <span key={index} style={{ left: (hour - 7) / 15 * 100 + "%" }}>
          {singleDay ? Math.floor(hour) + (hour % 1 ? ":30" : ":00") : hour}
        </span>;
      })}
    </div>
  </div>;
}

export function TimeAxis({ start, end, dayWidth, children }: {
  start: number; end: number; dayWidth: number; children: ReactNode;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 15000);
    return () => window.clearInterval(timer);
  }, []);
  const label = now === null ? "" : timeLabel(new Date(now).toISOString());
  const visible = now !== null && now >= start && now < end && label >= "07:00" && label < "22:00";
  const offset = visible ? chartMinute(now, start) / 900 * dayWidth : 0;
  const left = `calc(var(--frozen-width) + ${offset}px)`;
  return <>
    <div className="gantt-heading">
      {children}
      {visible && <span className="time-label"
        style={{ left: `clamp(calc(var(--frozen-width) + 22px), ${left}, calc(100% - 22px))` }}
        aria-label={"現在時刻 " + label}>{label}</span>}
    </div>
    {visible && <div className="current-time" style={{ left }}/>}
  </>;
}
