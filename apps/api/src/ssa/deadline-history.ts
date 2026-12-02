type Version = {
  referenceAt: Date | string;
  receivedAt: Date | string;
  originalDue?: string | null;
  currentDue?: string | null;
};

/** Rebuild from published evidence in source order, including late historical files. */
export function deadlineHistory(versions: Version[]) {
  const ordered = versions.slice().sort((a,b) =>
    +new Date(a.referenceAt)-+new Date(b.referenceAt) || +new Date(a.receivedAt)-+new Date(b.receivedAt));
  const changes: {previous: string|null; due: string|null; source: string; referenceAt: Date|string; receivedAt: Date|string; reason: null}[] = [];
  let previous: string|null = null;
  for (let i=0;i<ordered.length;i++) {
    const v=ordered[i], due=v.currentDue || v.originalDue || null;
    if(i>0 && due!==previous) changes.push({previous,due,source:v.currentDue?'Atual':v.originalDue?'Original':'Sem prazo',referenceAt:v.referenceAt,receivedAt:v.receivedAt,reason:null});
    previous=due;
  }
  return {changeCount:changes.length,lastChangedAt:changes.at(-1)?.referenceAt || null,changes:changes.reverse()};
}

/** Source timestamps carry the local operational calendar date. */
export function documentTiming(data: Record<string, unknown>, day: string) {
  function calendar(value: unknown) {
    if (typeof value !== 'string') return null;
    const date = value.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const timestamp = Date.parse(date);
    return Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(date)
      ? timestamp / 86400000 : null;
  }
  const difference = (end: number | null, start: number | null) =>
    end === null || start === null ? null : end - start;
  const today = calendar(day), issued = calendar(data.V), delivered = calendar(data.Y);
  const original = calendar(data.W), updated = calendar(data.X), effective = updated ?? original;
  const late = difference(delivered ?? today, effective);
  const tripDays = difference(calendar(data.AZ), today);
  return {
    ageDays: difference(today, issued),
    remainingDays: delivered === null ? difference(effective, today) : null,
    overdueDays: late === null ? null : Math.max(0, late),
    originalDeliveryDifference: difference(delivered, original),
    updatedDeliveryDifference: difference(delivered, updated),
    tripDays,
    tripStartStatus: tripDays === null ? 'Sem data de início' : tripDays < 0 ? 'Antiga' :
      tripDays === 0 ? 'Hoje' : tripDays === 1 ? 'Dia seguinte' : 'Dias seguintes',
  };
}
