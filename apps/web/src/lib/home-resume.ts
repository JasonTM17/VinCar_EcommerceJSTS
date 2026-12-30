export const week=7*86400000;
type Recent={slug:string;time:number};
export function recent(input: unknown, now = Date.now()): Recent[] {
  if (!Array.isArray(input)) return [];
  const bySlug = new Map<string, Recent>();
  for (const entry of input) {
    if (
      !entry ||
      typeof entry.slug !== "string" ||
      !/^[-a-z0-9]{1,64}$/.test(entry.slug) ||
      !Number.isFinite(entry.time) ||
      entry.time > now ||
      now - entry.time >= week
    ) {
      continue;
    }
    const existing = bySlug.get(entry.slug);
    if (!existing || entry.time > existing.time) {
      bySlug.set(entry.slug, { slug: entry.slug, time: entry.time });
    }
  }
  return [...bySlug.values()].sort((a, b) => b.time - a.time).slice(0, 5);
}
export function recordRecent(slug?:string){
 try{
 const data=JSON.parse(localStorage.getItem("ev.recent")||"[]");
 const result=recent(slug?[{slug,time:Date.now()},...(Array.isArray(data)?data:[])]:data);
 localStorage.setItem("ev.recent",JSON.stringify(result));return result
 }catch{return []}
}
export function suggestion(consent:boolean,draft:boolean,models:string[]){
 if(!consent)return "default";
 if(draft)return "draft";
 return models.length>1?"compare":models.length?"recent":"default"
}
