/** Philippine holiday planning data. National dates are verified against the linked proclamations. */
/** @typedef {'regular'|'special'|'working'|'local'|'other'|'observance'} HolidayKind */
/** @typedef {{id:string,date:string,name:string,kind:HolidayKind,scope:string,tentative:boolean,source:string}} Holiday */
/** @typedef {{year:number,holidays:Holiday[],checkedAt:string|null,stale:boolean,coverage:boolean,sources:string[],liveSources:string[]}} HolidayCalendar */
export const HOLIDAY_FEEDS = {
  office: 'https://www.officeholidays.com/ics/philippines',
  google: 'https://calendar.google.com/calendar/ical/en.philippines%23holiday%40group.v.calendar.google.com/public/basic.ics',
};
export const HOLIDAY_LABELS = {regular:'Regular holiday',special:'Special non-working',working:'Special working',local:'Local / regional',other:'Other holiday',observance:'Observance'};
const proclamation = year => `https://lawphil.net/executive/proc/proc${year-1}/proc_${year===2026?'1006_2025':'1427_2026'}.html`;
/** @returns {Holiday[]} */
export function officialHolidays(year) {
  if (![2026,2027].includes(year)) return [];
  const regular = [['01-01',"New Year's Day"],[year===2026?'04-02':'03-25','Maundy Thursday'],[year===2026?'04-03':'03-26','Good Friday'],['04-09','Araw ng Kagitingan'],['05-01','Labor Day'],['06-12','Independence Day'],[year===2026?'08-31':'08-30',"National Heroes' Day"],['11-30','Bonifacio Day'],['12-25','Christmas Day'],['12-30','Rizal Day']];
  const special = [[year===2026?'02-17':'02-06','Chinese New Year'],[year===2026?'04-04':'03-27','Black Saturday'],['08-21','Ninoy Aquino Day'],['11-01',"All Saints' Day"],['11-02',"All Souls' Day"],['12-08','Immaculate Conception'],['12-24','Christmas Eve'],['12-31',"Last Day of the Year"]];
  const holidays = [];
  for (const [kind, entries] of [['regular',regular],['special',special],['working',[['02-25','EDSA People Power Anniversary']]]]) {
    for (const [date,name] of entries) holidays.push({id:`official-${year}-${date}`,date:`${year}-${date}`,name,kind,scope:'Nationwide',tentative:false,source:proclamation(year)});
  }
  if(year===2026)for(const [date,name,number] of [['03-20',"Eid’l Fitr",1189],['05-27',"Eid’l Adha",1264]]) holidays.push({id:`official-${year}-${date}`,date:`${year}-${date}`,name,kind:'regular',scope:'Nationwide',tentative:false,source:`https://lawphil.net/executive/proc/proc2026/proc_${number}_2026.html`});
  return holidays.sort((a,b)=>a.date.localeCompare(b.date));
}
const unescape = value => value.replace(/\\n/gi,'\n').replace(/\\([,;\\])/g,'$1');
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
/** Parse all-day, concrete ICS dates only; never invent recurrence dates or treat timed events as holidays. */
export function parseHolidayICS(raw) {
  if(typeof raw!=='string'||raw.length>2_000_000||!raw.includes('BEGIN:VCALENDAR')||!raw.includes('END:VCALENDAR'))throw new Error('Invalid holiday calendar');
  const unfolded=raw.replace(/\r?\n[ \t]/g,'');
  const events=[];
  for(const block of unfolded.split('BEGIN:VEVENT').slice(1)){
    if(!block.includes('END:VEVENT'))continue;
    const fields={};
    for(const line of block.split('END:VEVENT')[0].split(/\r?\n/)){
      const colon=line.indexOf(':');if(colon<0)continue;
      fields[line.slice(0,colon).split(';')[0]]=unescape(line.slice(colon+1));
    }
    if(fields.STATUS==='CANCELLED'||!/^\d{8}$/.test(fields.DTSTART||'')||!fields.SUMMARY)continue;
    const date=fields.DTSTART.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
    if(!validDate(date))continue;
    let count=1;
    if (/^\d{8}$/.test(fields.DTEND||'')) {
      const end=fields.DTEND.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
      if(!validDate(end))continue;
      count=(Date.parse(end)-Date.parse(date))/86400000;
      if(count<1||count>31)continue;
    }
    for(let day=0;day<count;day++)events.push({date:new Date(Date.parse(date)+day*86400000).toISOString().slice(0,10),name:fields.SUMMARY.slice(0,220),description:(fields.DESCRIPTION||'').slice(0,2000),url:fields.URL||''});
  }
  if(!events.length)throw new Error('Empty holiday calendar');
  return events;
}
const normalize = name => name.toLowerCase().replace(/^philippines:\s*/,'').replace(/\([^)]*\)/g,'').replace(/[^a-z0-9]/g,'');
function locality(text){
  if(/metro manila|manila only/i.test(text))return 'Metro Manila';
  if(/quezon.*aurora/i.test(text))return 'Quezon City, Quezon and Aurora';
  if(/cebu city/i.test(text))return 'Cebu City';
  if(/cebu/i.test(text))return 'Cebu';
  if(/davao/i.test(text))return 'Davao City';
  if(/manila/i.test(text))return 'Manila';
  return 'Check local coverage';
}
/** @returns {Holiday[]} */
export function mergeHolidayFeeds(year, office=[], google=[]){
  const result=officialHolidays(year);
  const officialDates=new Set(result.map(h=>h.date));
  const seen=new Set(result.map(h=>`${h.date}:${normalize(h.name)}`));
  for(const [provider,events] of [['office',office],['google',google]])for(const event of events){
    if(!event.date.startsWith(`${year}-`))continue;
    const text=event.name+' '+event.description;
    const regional=/regional holiday/i.test(event.name);
    const observance=/^Observance/i.test(event.description);
    if(officialDates.has(event.date)&&!regional&&!observance)continue;
    const name=event.name.replace(/^Philippines:\s*/,'').replace(/\s*\(Regional Holiday\)/i,'').trim();
    const key=`${event.date}:${normalize(name)}`;
    if(seen.has(key)||result.some(h=>h.date===event.date&&h.kind==='working'&&/people power/i.test(name)))continue;
    /** @type {HolidayKind} */
    let kind=observance?'observance':'other';
    if(provider==='office')kind=regional?'local':/special.*working/i.test(text)&&!/non[ -]?working/i.test(text)?'working':/non[ -]?working/i.test(text)?'special':/regular holiday|eid.?[’'l\s-]*(fitr|adha)|eidul adha/i.test(text)?'regular':'other';
    const eid=/eid|fitr|adha/i.test(name);
    const tentative=/tentative|estimated|to be confirmed|to be proclaimed/i.test(text)||(eid&&!/confirmed by (?:govt|government)/i.test(text));
    let source=provider==='office'?'https://www.officeholidays.com/countries/philippines':'https://calendar.google.com/calendar/embed?src=en.philippines%23holiday%40group.v.calendar.google.com';
    try{const url=new URL(event.url);if(url.protocol==='https:'&&['www.officeholidays.com','officeholidays.com'].includes(url.hostname))source=url.href;}catch{}
    result.push({id:`${provider}-${event.date}-${normalize(name)}`,date:event.date,name,kind,scope:regional?locality(text):kind==='regular'||kind==='special'||kind==='working'?'Nationwide':kind==='observance'?'Observance':'Check local coverage',tentative,source});seen.add(key);
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
}
/** Public feeds only. No credentials, database access, or user-provided upstream URLs. */
export async function loadHolidayCalendar(year,{fetcher=fetch,force=false}={}){
  if(!Number.isInteger(year)||year<2000||year>2100)throw new Error('Invalid holiday year');
  const sources=Object.values(HOLIDAY_FEEDS);
  const feeds=await Promise.allSettled(sources.map(async url=>{
    const response=await fetcher(url,{...(force?{cache:'no-store'}:{next:{revalidate:900}}),signal:AbortSignal.timeout(6000)});
    if(!response.ok)throw new Error('Holiday source unavailable');
    return parseHolidayICS(await response.text());
  }));
  const holidays=mergeHolidayFeeds(year,...feeds.map(result=>result.status==='fulfilled'?result.value:[]));
  return {year,holidays,checkedAt:new Date().toISOString(),stale:feeds.some(result=>result.status==='rejected'),coverage:holidays.length>0,sources,liveSources:sources.filter((_,index)=>feeds[index].status==='fulfilled')};
}
