"use client";

import { useState } from "react";

export default function UrgentPosition() {
  const [urgent, setUrgent] = useState(false);
  return <>
    <label className="checkbox urgent-checkbox">
      <input type="checkbox" name="urgent" checked={urgent} onChange={event => setUrgent(event.target.checked)} />
      飛び込みで挿入
    </label>
    {urgent && <label>機械ごとの挿入順位
      <input name="urgentRank" type="number" min={1} step={1} defaultValue={1} required />
    </label>}
  </>;
}
