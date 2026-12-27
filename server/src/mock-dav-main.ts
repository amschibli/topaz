import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MockDav } from './mock-dav.ts'
import { MockImap } from './mock-imap.ts'
import { MockSchool } from './mock-school.ts'
import { MockTools } from './mock-tools.ts'

// The zone of the events below and of the browser check, so that both have the same today, also just after midnight.
process.env.TZ = 'Europe/Berlin'
const dir = join(import.meta.dirname, '../fixtures/vault')
const dav = new MockDav()
for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue
  const full = join(f.parentPath, f.name)
  dav.put(full.slice(dir.length + 1), readFileSync(full))
}
// Events around today, so there is always something to see.
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}` }
const event = (uid: string, ...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mock//EN', 'BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20260101T000000Z', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
dav.calendars.add('personal', 'Personal', '#0082c9')
dav.calendars.add('garden', 'Garden club', '#5b8c1f')
dav.calendars.add('contact_birthdays', 'Contact birthdays', '#c9367c', false)
dav.calendars.add('shopping', 'Shopping', '#8a5a00', true, true)
dav.calendars.put('shopping', 'bread.ics', 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VTODO\nUID:bread\nSUMMARY:Buy bread\nPRIORITY:5\nEND:VTODO\nEND:VCALENDAR')
dav.calendars.put('personal', 'dentist.ics', event('dentist', `DTSTART;TZID=Europe/Berlin:${day(0)}T143000`, `DTEND;TZID=Europe/Berlin:${day(0)}T151500`, 'SUMMARY:Dentist', 'LOCATION:Example Street 1'))
dav.calendars.put('garden', 'meeting.ics', event('meeting', `DTSTART;TZID=Europe/Berlin:${day(-13)}T190000`, `DTEND;TZID=Europe/Berlin:${day(-13)}T203000`, 'RRULE:FREQ=WEEKLY', 'SUMMARY:Garden club', 'ATTENDEE;CN=Ana:mailto:ana@example.com'))
dav.calendars.put('garden', 'show.ics', event('show', `DTSTART;VALUE=DATE:${day(2)}`, `DTEND;VALUE=DATE:${day(5)}`, 'SUMMARY:Flower show'))
dav.calendars.put('contact_birthdays', 'ana.ics', event('ana', `DTSTART;VALUE=DATE:1990${day(1).slice(4).replace('0229', '0228')}`, 'RRULE:FREQ=YEARLY', 'TRANSP:TRANSPARENT', 'SUMMARY:Ana (*1990)'))
const linked = event('lecture', `DTSTART;TZID=Europe/Berlin:${day(1)}T081500`, `DTEND;TZID=Europe/Berlin:${day(1)}T100000`, 'SUMMARY:Lecture', 'LOCATION:Hall 3').replace('PRODID', 'X-WR-CALNAME:University\r\nPRODID')
// Another port lets two browser checks run at the same time, each with its own notes. The school and the push service are next to it.
const port = Number(process.env.TOPAZ_DEV_DAV ?? 18001)
await dav.listen(port)
const school = new MockSchool()
school.calendars.add('lessons', 'Lessons', '#b3541e', false)
school.calendars.add('exams', 'Exams', '#7a3fb0')
school.calendars.put('lessons', 'physics.ics', event('physics', `DTSTART;TZID=Europe/Berlin:${day(-7)}T080000`, `DTEND;TZID=Europe/Berlin:${day(-7)}T094500`, 'RRULE:FREQ=WEEKLY', 'SUMMARY:Physics', 'LOCATION:Room 12'))
school.calendars.put('exams', 'maths.ics', event('maths', `DTSTART;TZID=Europe/Berlin:${day(1)}T100000`, `DTEND;TZID=Europe/Berlin:${day(1)}T113000`, 'SUMMARY:Maths exam'))
school.feed = linked
await school.listen(port + 2)
console.log(`Mock school calendar: ${school.origin} (${school.username} / ${school.password}), and by link ${school.origin}/published/calendar.ics?key=made-up`)
const mail = new MockImap()
mail.put('INBOX', 'From: Shop <shop@mail.example>\nSubject: Not for the notes\n\nBuy now!')
mail.put('Topaz', `From: Ben Keller <ben@mail.example>
To: anna@mail.example
Subject: =?utf-8?Q?Fwd:_Ausflug_n=C3=A4chste_Woche?=
Date: Fri, 25 Dec 2026 18:30:00 +0100
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary=b1

--b1
Content-Type: text/plain; charset=utf-8

Hallo Anna

Der Zug fährt um 08:12 auf Gleis 7.

- Znüni mitnehmen
- gute Schuhe

--b1
Content-Type: text/plain; name=plan.txt
Content-Disposition: attachment; filename=plan.txt
Content-Transfer-Encoding: base64

UGxhbg==
--b1--`)
await mail.listen(port + 5)
console.log(`Mock mailbox: ${mail.address} (${mail.username} / ${mail.password}, folder Topaz)`)
const tools = new MockTools()
await tools.listen(port + 4)
console.log(`Mock grammar, issues and own tools: ${tools.origin}, /tool/host, /mcp (token ${tools.token})`)
console.log(`Mock WebDAV with test notes: ${dav.baseUrl} (in memory, resets on restart)`)
