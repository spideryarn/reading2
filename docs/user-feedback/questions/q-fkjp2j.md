---
id: q-fkjp2j
report: none
status: open
asked: 2026-12-24
title: Shall we get the slow server moved to a different machine at Hetzner?
refs: session fix-readiness-slow · docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md · docs/postmortems/261223a-a-fixed-timeout-over-a-duration-nobody-was-watching-grow.md
---
The server the agents work on became noticeably slower on 17 November and has stayed that way. Only you can ask Hetzner about it or switch it off and on. Shall we? Tag: slow-server.

A. Ask Hetzner first. You open a support ticket in their console; I have put the text under Details. Costs a few minutes and interrupts nothing. They may say no, or say nothing is wrong.
B. Switch the server fully off and on from Hetzner's console. It may come back on a faster machine, but that is not promised. Every agent session on the server ends and has to be started again. I am told a restart for updates is planned soon anyway: doing it as a full power off and on, instead of an ordinary restart, would cost nothing extra.
C. Leave it. Nothing is broken now: the test run that had stopped finishing can finish again. Everything on the server stays slower, including deploys.

Recommendation: B, if that restart is happening anyway, then A if it is still slow. If no restart is planned, A first.

Details

What we saw. The full test run on the server used to take about 92 minutes. From 17 November every run was cut off at two hours. Part of the cause was ours, and is dealt with: the run was using only 2 of the server's 16 processors, and now uses 8 when the server is quiet. Timed once, it took 69 minutes.

The other part is the server. At 09:38 that morning its system log recorded its clock being disturbed by half a second. From about that hour, small routine jobs that have nothing to do with our tests began using 20 to 60 per cent more processor time, and have done since. We changed nothing on the server at that time.

What we think happened. Hetzner probably moved our server onto a different physical machine, one that is slower or shared with busier neighbours. That is a guess from the clock disturbance; we cannot see it from inside.

Why the kind of restart matters. An ordinary restart normally keeps the server on the same physical machine. A full power off and on gives Hetzner the chance to place it on another. I will not know which we got except by timing it afterwards.

What would decide it. If deploys and test runs feel fast enough, C is fine. A costs almost nothing, so it is worth doing first.

Text for the ticket:
Server 164112032 (fsn1-dc14) has had lower CPU performance since 17 November 2026, about 09:38 UTC. The guest kernel then logged "Marking clocksource 'tsc' as unstable", with the TSC 502 ms behind kvm-clock. Since then the same workloads use roughly 20 to 60 per cent more CPU time, with no steal time reported. Was the server migrated to another host at that time? Could you check the host, or move the server to a less loaded one?
