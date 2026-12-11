import test from 'node:test';
import assert from 'node:assert/strict';
import {officialHolidays,parseHolidayICS,mergeHolidayFeeds,loadHolidayCalendar,HOLIDAY_FEEDS} from '../lib/ph-holidays.mjs';
const ics=body=>`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR`;
const event=(date,name,description='',extra='')=>`BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${date}\r\nSUMMARY:${name}\r\nDESCRIPTION:${description}\r\n${extra}\r\nEND:VEVENT`;

test('verified regular, special non-working and special working dates remain distinct',()=>{
 const a=officialHolidays(2026),b=officialHolidays(2027);
 assert.equal(a.find(h=>h.date==='2026-02-25').kind,'working');
 assert.equal(b.find(h=>h.date==='2027-02-06').kind,'special');
 assert.equal(b.find(h=>h.date==='2027-03-25').name,'Maundy Thursday');
 assert.equal(a.find(h=>h.date==='2026-03-20').kind,'regular');
 assert.equal(a.find(h=>h.date==='2026-05-27').kind,'regular');
 assert.equal(b.some(h=>/fitr|adha/i.test(h.name)),false,'Unproclaimed 2027 Eid dates must not be invented');
 assert.deepEqual(officialHolidays(2040),[]);
});
test('ICS unfolds and unescapes, expands exclusive all-day spans, ignores cancellations and timed events',()=>{
 const parsed=parseHolidayICS(ics(event('20261230','A long\\, holiday\r\n  name','A\\nB','DTEND;VALUE=DATE:20270102')+event('20260230','Invalid')+event('20260101T010000Z','Timed')+event('20260201','Cancelled','','STATUS:CANCELLED')));
 assert.deepEqual(parsed.map(h=>h.date),['2026-12-30','2026-12-31','2027-01-01']);
 assert.equal(parsed[0].name,'A long, holiday name');assert.equal(parsed[0].description,'A\nB');
 assert.throws(()=>parseHolidayICS('<html>unavailable</html>'));
 assert.throws(()=>parseHolidayICS(ics('')));
});
test('live additions preserve locality, observances and tentative dates without overriding official categories',()=>{
 const office=parseHolidayICS(ics(event('20260225','Philippines: People Power Anniversary','Special non-working day')+event('20261225','Philippines: City Day (Regional Holiday)','Metro Manila only.','URL:javascript:alert(1)')+event('20270310',"Philippines: Eid'l Fitr",'Date to be confirmed')));
 const google=parseHolidayICS(ics(event('20261225','Christmas Day','Public holiday')+event('20260123','First Philippine Republic Day','Observance')+event('20260826','Local religious occasion','Public holiday')));
 const all=mergeHolidayFeeds(2026,office,google);
 assert.equal(all.filter(h=>h.date==='2026-02-25').length,1);
 assert.equal(all.find(h=>h.date==='2026-02-25').kind,'working');
 assert.equal(all.find(h=>h.name==='City Day').scope,'Metro Manila');
 assert.match(all.find(h=>h.name==='City Day').source,/^https:/);
 assert.equal(all.filter(h=>h.name==='Christmas Day').length,1);
 assert.equal(all.find(h=>h.name==='First Philippine Republic Day').kind,'observance');
 assert.equal(all.find(h=>h.name==='Local religious occasion').scope,'Check local coverage');
 assert.equal(mergeHolidayFeeds(2027,office,[]).find(h=>/Fitr/.test(h.name)).tentative,true);
});
test('feed failures keep verified national dates and unsupported years report missing coverage',async()=>{
 const fetcher=async()=>{throw new Error('offline');};
 const a=await loadHolidayCalendar(2026,{fetcher});assert.equal(a.stale,true);assert.equal(a.coverage,true);assert.deepEqual(a.holidays,officialHolidays(2026));
 assert.equal((await loadHolidayCalendar(2040,{fetcher})).coverage,false);
 await assert.rejects(loadHolidayCalendar(9999,{fetcher}));
});
test('refresh uses fixed public URLs without credentials and one failed provider does not block additions',async()=>{
 const calls=[];
 const fetcher=async(url,options)=>{calls.push({url,options});if(url===HOLIDAY_FEEDS.google)throw new Error('offline');return new Response(ics(event('20261012','Philippines: City Day (Regional Holiday)','Davao City')));};
 const data=await loadHolidayCalendar(2026,{fetcher,force:true});
 assert.equal(data.stale,true);assert.equal(data.liveSources.length,1);assert.equal(data.holidays.find(h=>h.name==='City Day').kind,'local');
 assert.deepEqual(calls.map(c=>c.url),Object.values(HOLIDAY_FEEDS));
 assert.ok(calls.every(c=>c.options.cache==='no-store'&&!c.options.headers));
});
