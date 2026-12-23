export function bankChanges(transactions,bank) {
  const incoming=new Map((bank?.transactions || []).filter(t=>t.source==='plaid').map(t=>[t.sourceId,t]));
  const removed=new Set(bank?.removedSourceIds || []);
  return transactions.flatMap(row=>{
    const ids=[row.sourceId,...(Array.isArray(row.altSourceIds)?row.altSourceIds:[])];
    const fresh=ids.map(id=>incoming.get(id)).find(Boolean);
    if (fresh ? fresh.date===row.date && Math.round(fresh.amount*100)===Math.round(row.amount*100) : !ids.some(id=>removed.has(id))) return [];
    const version=fresh ? fresh.date+'/'+Math.round(fresh.amount*100) : 'removed';
    return row.bankReview?.version===version ? [] : [{row,fresh,version}];
  });
}
