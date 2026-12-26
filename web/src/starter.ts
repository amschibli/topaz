import { t } from './i18n.ts'

/** Ready-made templates for people who look after servers and software. */
export const starterTemplates = (): { name: string; text: string }[] => [
  { name: t`Server`, text: t`---
tags: [server]
host:
ip:
user:
port: 22
system:
---
# {{title}}

What it does:

## Log in

~~~bash
ssh -p {{port=22}} {{user}}@{{host}}
~~~

## Services

| Service | Port | Configuration |
| ------- | ---- | ------------- |
|         |      |               |

## Backup

- What and where to:
- Last restore test:

## History

- {{date}} Set up
` },
  { name: t`Incident`, text: t`---
tags: [incident]
status: open
start: {{date}} {{time}}
end:
systems: []
---
# {{title}}

## What is broken

Who notices it, and since when?

## Timeline

- {{time}} Noticed

## Cause

## Solution

## So that it does not happen again

- [ ] 
` },
  { name: t`Runbook`, text: t`---
tags: [runbook]
host:
---
# {{title}}

What this is for, and when it is needed:

## Before

- [ ] Backup is there and was tested
- [ ] Everyone affected knows about it

## Steps

- [ ] Log in
~~~bash
ssh {{user=root}}@{{host}}
~~~
- [ ] 

## Check

- [ ] The service answers
` },
  { name: t`Change`, text: t`---
tags: [change]
status: planned
date: {{date}}
systems: []
---
# {{title}}

## Why

## Before

- [ ] Backup is there and was tested
- [ ] Everyone affected knows about it

## Steps

1. 

## Check

- [ ] 

## Way back

What to do if it goes wrong:
` },
  { name: t`Decision`, text: t`---
tags: [decision]
status: proposed
date: {{date}}
---
# {{title}}

## Situation

## Options

1. 

## Decision

## Consequences

- Good:
- Bad:
` },
]
