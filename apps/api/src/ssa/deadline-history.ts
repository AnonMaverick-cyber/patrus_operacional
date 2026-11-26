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
