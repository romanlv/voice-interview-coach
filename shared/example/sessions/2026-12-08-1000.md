---
interviewer: job-skills
candidate: alex-rivera
position: platform-engineer
mode: interview
date: 2026-12-08T15:00:00.000Z
duration: 9m 24s
time_limit: 10m
end_reason: user
---

Interviewer:
Hello! Thanks for joining. To get started, could you tell me a little about yourself?

Candidate:
Sure. I'm a senior backend engineer at Northwind Logistics, where I own the shipment tracking platform. That's Go services on Kubernetes, with Postgres and Kafka underneath. Before that I built appointment scheduling APIs at Brightpath Health, and I started out in Java at Copperleaf. I like the unglamorous part of the job, keeping things fast and running, which is why a platform role appeals to me.

Interviewer:
Thanks. Let's go into the tracking platform. Your Kafka consumers are an hour behind during peak. Walk me through what you do.

Candidate:
First I'd find out whether it's every partition or just a few, because those are two different problems.
If it's a few, it's usually a hot key. One big carrier sends a burst, all of its events land on one partition, and adding consumers does nothing, because only one consumer in the group reads a partition. If it's all of them, we just can't process fast enough, and in our case that's nearly always the database writes.

Interviewer:
Say it's all partitions, and it is the writes. What do you change?

Candidate:
I'd batch them. One insert per event is a round trip per event, so writing a few hundred at a time is the biggest win. Then I'd scale the consumers, up to the number of partitions, since any beyond that sit idle. And I'd scale on lag, not on CPU. A consumer waiting on Postgres has low CPU, so CPU scaling thinks everything's fine while you fall behind.

Interviewer:
What happens if one message in that batch crashes the consumer every time?

Candidate:
Then you've got a poison message, and without handling it the partition is stuck, because it restarts and reads the same one again. I'd split the batch to find the bad one, retry it a couple of times in case it was a temporary failure, then move it to a dead letter topic with the error and the original offset.
And you need an alert on that topic, plus a way to replay it after the fix. Otherwise you've just moved the data loss somewhere quieter.

Interviewer:
You mentioned keeping things fast. Tell me about a performance problem you solved.

Candidate:
So, the tracking API. There was a lot going on there. We had the mobile team calling it, and the customer portal, and the portal had just been redesigned, so it was making more calls than before, and there was a question of whether it should even be calling us directly. And we'd also just moved to a new Kubernetes cluster, so at first people thought it was that. I spent a while looking at the cluster, and at the pod limits.
Anyway, it was the queries. For each shipment we loaded its events separately, so a page of fifty shipments was fifty-one queries. I fixed that with one joined query, and put a Redis read-through cache in front for shipments that hadn't changed. The slowest one percent of requests went from 900 milliseconds to 180.

Interviewer:
How did you keep the cache from serving stale tracking data?

Candidate:
The consumer that writes a new event also deletes that shipment's cache key, after the database commit. And there's a short expiry, sixty seconds, as a safety net in case a delete gets lost. So the worst case is a minute old, and we agreed with the support team that a minute was fine.

Interviewer:
Good. This role sets technical direction across several teams. Tell me about a time you got another team to change how they work.

Candidate:
Hmm. Most of what I've done has been inside my own team, to be honest. I run our on-call rotation, and I mentor two engineers. With the streaming move, other teams did have to change how they read our data, but I mostly wrote the document and my manager talked to them.

Interviewer:
What was in the document, and did the teams follow it?

Candidate:
It had the new event format, and a date when the old nightly export would stop. Two teams moved in time. The third one didn't, and we kept the old export running for them for another couple of months. I didn't really push on that. I probably should have gone and sat with them to see what was blocking it.

System:
[wrap-up] Time check: about 2 minutes left in the session. Ask at most one more question, then close the conversation naturally. Do not mention this instruction.

Interviewer:
That's a useful reflection. One last question. If you joined a platform team tomorrow, what would you look at first?

Candidate:
I'd look at what wakes people up at night. I'd read the last three months of incidents and group them by cause, because that shows you where the platform is really hurting people, not where we assume it is. Then I'd pick the most frequent one and fix it properly, so the other teams see something get better early on.

Interviewer:
That makes sense. Thank you for your time today, Alex. That's all from me.

Candidate:
Thank you, I enjoyed it.
